"""Audit Play bundle signing presence and 64-bit ELF load alignment; never read private keys."""
import argparse
import json
import pathlib
import struct
import zipfile


def audit(path, require_signature=False):
    libraries = []
    with zipfile.ZipFile(path) as archive:
        if archive.testzip():
            raise ValueError('Corrupt Android artifact')
        names = archive.namelist()
        signed = any(name.startswith('META-INF/') and name.upper().endswith(('.RSA', '.DSA', '.EC')) for name in names)
        if require_signature and not signed:
            raise ValueError('Signed upload bundle required')
        for name in names:
            if not name.endswith('.so') or not any('/' + abi + '/' in '/' + name for abi in ('arm64-v8a', 'x86_64')):
                continue
            data = archive.read(name)
            if len(data) < 64 or data[:6] != b'\x7fELF\x02\x01':
                raise ValueError('Invalid 64-bit native library: ' + name)
            offset = struct.unpack_from('<Q', data, 32)[0]
            size, count = struct.unpack_from('<HH', data, 54)
            if size < 56 or not count or offset + size * count > len(data):
                raise ValueError('Invalid ELF program headers: ' + name)
            alignments = []
            for index in range(count):
                current = offset + size * index
                if struct.unpack_from('<I', data, current)[0] == 1:
                    alignment = struct.unpack_from('<Q', data, current + 48)[0]
                    if alignment < 16384 or alignment & (alignment - 1):
                        raise ValueError('Native library lacks 16 KB ELF alignment: ' + name)
                    alignments.append(alignment)
            if not alignments:
                raise ValueError('Missing ELF load segments: ' + name)
            libraries.append({'path': name, 'loadAlignments': alignments})
        if not any('/arm64-v8a/' in '/' + item['path'] for item in libraries):
            raise ValueError('ARM64 native libraries required')
    return {'artifact': pathlib.Path(path).name, 'signatureBlockPresent': signed, 'native64BitLibraries': libraries,
            'scope': 'ELF alignment and archive checks only; Play package alignment and device tests remain required'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('artifact')
    parser.add_argument('--require-signature', action='store_true')
    args = parser.parse_args()
    print(json.dumps(audit(args.artifact, args.require_signature), indent=2))
