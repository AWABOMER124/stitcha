"""Read-only Play release checks. Reports blockers without loading signing secrets."""
import argparse
import json
import pathlib
import re
import urllib.error
import urllib.parse
import urllib.request


def inspect_url(url, expect_api=False):
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        return {'passed': False, 'reason': 'An explicit HTTPS URL without credentials is required'}
    try:
        try:
            response = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Wasla-Play-Readiness/1.0'}), timeout=20)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            body = response.read(2 * 1024 * 1024).decode('utf-8', errors='replace')
            final = urllib.parse.urlsplit(response.geturl())
            same_origin = (final.scheme, final.hostname, final.port) == (parsed.scheme, parsed.hostname, parsed.port)
            if expect_api:
                try:
                    payload = json.loads(body)
                except ValueError:
                    payload = None
                passed = same_origin and response.status == 401 and 'no-store' in response.headers.get('Cache-Control', '') and isinstance(payload, dict)
            else:
                passed = same_origin and response.status == 200 and 'وصلة للأعمال' in body
            return {'passed': passed, 'httpStatus': response.status, 'sameOrigin': same_origin,
                    'reason': 'ready' if passed else 'Business API or business-app public policy is not deployed/ready'}
    except (OSError, ValueError) as error:
        return {'passed': False, 'reason': type(error).__name__}


def check(listing_path, api_url):
    listing = json.loads(pathlib.Path(listing_path).read_text(encoding='utf-8-sig'))
    checks = {
        'supportEmail': {'passed': bool(re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', listing.get('supportEmail') or ''))},
        'listingLengths': {'passed': all(0 < len(listing.get(key, '')) <= limit for key, limit in [('name', 30), ('shortDescription', 80), ('fullDescription', 4000)])},
        'api': inspect_url(api_url, expect_api=True),
        'privacy': inspect_url(listing['privacyPolicy']),
        'accountDeletion': inspect_url(listing['accountDeletion']),
    }
    return {'appId': listing['appId'], 'passed': all(item['passed'] for item in checks.values()), 'checks': checks,
            'scope': 'Read-only public endpoint/listing checks; does not certify Play account, keys, mailbox ownership, device acceptance or Data safety',
            'productionWrites': False, 'uploadedToPlay': False}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--listing', default='docs/google-play/listing-ar.json')
    parser.add_argument('--api', required=True)
    parser.add_argument('--output')
    args = parser.parse_args()
    result = check(args.listing, args.api)
    report = json.dumps(result, ensure_ascii=False, indent=2) + '\n'
    if args.output:
        pathlib.Path(args.output).write_text(report, encoding='utf-8')
    print(report)
    raise SystemExit(0 if result['passed'] else 1)
