"""Read AAPT2's compiled XmlNode manifest without executing the app or opening any key.

Wire field definitions: AOSP frameworks/base/tools/aapt2/Resources.proto.
"""
import argparse
import hashlib
import json
import pathlib
import zipfile

def varint(data, offset):
    value = 0
    for shift in range(0, 70, 7):
        byte = data[offset]; offset += 1; value |= (byte & 127) << shift
        if byte < 128:
            return value, offset
    raise ValueError('Invalid protobuf varint')

def fields(data):
    result = {}; offset = 0
    while offset < len(data):
        tag, offset = varint(data, offset); number, wire = tag >> 3, tag & 7
        if not number:
            raise ValueError('Invalid field')
        if wire == 0:
            value, offset = varint(data, offset)
        elif wire == 2:
            size, offset = varint(data, offset); value = data[offset:offset + size]
            if len(value) != size:
                raise ValueError('Truncated field')
            offset += size
        elif wire in (1, 5):
            size = 8 if wire == 1 else 4; value = data[offset:offset + size]; offset += size
        else:
            raise ValueError('Unsupported wire type')
        result.setdefault(number, []).append(value)
    return result

def text(row, number):
    return row.get(number, [b''])[0].decode()

def attribute(data):
    row = fields(data); value = text(row, 3)
    if not value and 6 in row:
        item = fields(row[6][0])
        if 7 in item:
            primitive = fields(item[7][0])
            for key in (6, 7, 8):
                if key in primitive:
                    value = bool(primitive[key][0]) if key == 8 else primitive[key][0]
    return text(row, 2), value

def audit(path):
    tags = []
    def node(data):
        row = fields(data)
        if 1 not in row:
            return
        element = fields(row[1][0])
        tags.append({'tag': text(element, 3), 'attributes': dict(attribute(a) for a in element.get(4, []))})
        for child in element.get(5, []):
            node(child)
    with zipfile.ZipFile(path) as archive:
        if archive.testzip():
            raise ValueError('Corrupt bundle')
        node(archive.read('base/manifest/AndroidManifest.xml'))
    manifest = next(t['attributes'] for t in tags if t['tag'] == 'manifest')
    sdk = next(t['attributes'] for t in tags if t['tag'] == 'uses-sdk')
    application = next(t['attributes'] for t in tags if t['tag'] == 'application')
    metadata = {t['attributes'].get('name'): t['attributes'].get('value') for t in tags if t['tag'] == 'meta-data'}
    assert manifest['package'] == 'shop.wassla.business', 'Wrong package'
    assert str(sdk['minSdkVersion']) == '24' and str(sdk['targetSdkVersion']) == '36', 'Wrong SDK'
    assert application['usesCleartextTraffic'] in (False, 'false') and application['allowBackup'] in (False, 'false'), 'Unsafe release settings'
    for name in ('firebase_messaging_auto_init_enabled', 'firebase_analytics_collection_enabled'):
        assert metadata[name] in (False, 'false'), 'Unexpected SDK auto-init'
    return {'manifest': manifest, 'sdk': sdk, 'application': application, 'metadata': metadata,
            'permissions': [t['attributes']['name'] for t in tags if t['tag'] == 'uses-permission'],
            'sha256': hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()}

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('bundle')
    parser.add_argument('--version-name')
    parser.add_argument('--version-code')
    args = parser.parse_args()
    result = audit(args.bundle)
    if args.version_name:
        assert result['manifest']['versionName'] == args.version_name, 'Wrong version name'
    if args.version_code:
        assert str(result['manifest']['versionCode']) == args.version_code, 'Wrong version code'
    print(json.dumps(result, ensure_ascii=True, indent=2))
