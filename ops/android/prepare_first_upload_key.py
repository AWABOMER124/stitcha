"""Explicit first-upload bootstrap; encrypted backup only, never automatic rotation."""
import hashlib
import io
import json
import os
import pathlib
import secrets
import ssl
import subprocess
import tarfile
import urllib.request

REPOSITORY = 'AWABOMER124/stitcha'
RECIPIENT = 'A154464B5F5D268DF76AD2BF63B568152556F98B'
SIGNING_FIELDS = ('WASLA_BUSINESS_KEYSTORE_BASE64', 'WASLA_BUSINESS_STORE_PASSWORD', 'WASLA_BUSINESS_KEY_ALIAS', 'WASLA_BUSINESS_KEY_PASSWORD')


def validate_bootstrap(environ, previous_bundle=False):
    if environ.get('CONFIRM_NEW_UPLOAD_KEY') != 'true':
        raise ValueError('Explicit owner confirmation of a new first-upload key is required')
    if environ.get('GITHUB_REPOSITORY') != REPOSITORY or environ.get('GITHUB_REF') != 'refs/heads/main':
        raise ValueError('First-upload bootstrap is restricted to the trusted main repository')
    if any(environ.get(name) for name in SIGNING_FIELDS) or previous_bundle:
        raise ValueError('An existing signing configuration or bundle must never be replaced by bootstrap')


def prior_bundle_exists(token):
    def get(path):
        request = urllib.request.Request('https://api.github.com/repos/' + REPOSITORY + path, headers={
            'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + token,
            'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Wasla-first-upload-key-guard'})
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.load(response)
    for workflow in ('android-business-play.yml', 'android-business-first-play.yml'):
        runs = get('/actions/workflows/' + workflow + '/runs?branch=main&event=workflow_dispatch&status=completed&per_page=100')
        if runs.get('total_count', 0) > 100:
            raise ValueError('Manual signing-history review required; history exceeds the bounded guard')
        for run in runs['workflow_runs']:
            jobs = get('/actions/runs/' + str(run['id']) + '/jobs?per_page=100')
            if jobs.get('total_count', 0) > 100:
                raise ValueError('Manual job-history review required')
            if run_contains_bundle(jobs['jobs'], []):
                return True
            artifacts = get('/actions/runs/' + str(run['id']) + '/artifacts?per_page=100')
            if artifacts.get('total_count', 0) > 100:
                raise ValueError('Manual artifact-history review required')
            if run_contains_bundle([], artifacts['artifacts']):
                return True
    return False


def run_contains_bundle(jobs, artifacts):
    # Expired/deleted artifact bytes must not silently allow key rotation.
    for job in jobs:
        if job.get('conclusion') == 'success':
            return True
        if any(step.get('conclusion') == 'success' and step.get('name', '').startswith('Build signed ') for step in job.get('steps', [])):
            return True
    return any(item['name'] in ('wasla-business-play-bundle', 'wasla-business-first-play-bundle') for item in artifacts)


def main():
    validate_bootstrap(os.environ)
    validate_bootstrap(os.environ, prior_bundle_exists(os.environ['GITHUB_TOKEN']))
    destination = pathlib.Path(os.environ['RUNNER_TEMP']) / 'wasla-first-upload'
    destination.mkdir(mode=0o700, exist_ok=False)
    store = destination / 'wasla-upload.p12'
    certificate = destination / 'upload-certificate.pem'
    backup = destination / 'upload-key-backup.tar.gpg'
    password = secrets.token_urlsafe(48)
    print('::add-mask::' + password, flush=True)
    environment = dict(os.environ, WASLA_BOOTSTRAP_PASSWORD=password)
    keytool = str(pathlib.Path(os.environ['JAVA_HOME_17_X64']) / 'bin/keytool')
    subprocess.run([keytool, '-genkeypair', '-noprompt', '-storetype', 'PKCS12', '-keystore', str(store),
                    '-alias', 'wasla-upload', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10950',
                    '-dname', 'CN=Wasla Business Upload, O=Wasla', '-storepass:env', 'WASLA_BOOTSTRAP_PASSWORD',
                    '-keypass:env', 'WASLA_BOOTSTRAP_PASSWORD'], env=environment, check=True, capture_output=True)
    store.chmod(0o600)
    subprocess.run([keytool, '-exportcert', '-rfc', '-keystore', str(store), '-alias', 'wasla-upload',
                    '-storepass:env', 'WASLA_BOOTSTRAP_PASSWORD', '-file', str(certificate)],
                   env=environment, check=True, capture_output=True)
    fingerprint = hashlib.sha256(ssl.PEM_cert_to_DER_cert(certificate.read_text())).hexdigest()
    gpg_home = destination / 'gpg-public-only'
    gpg_home.mkdir(mode=0o700)
    gpg = ['gpg', '--homedir', str(gpg_home), '--batch']
    subprocess.run(gpg + ['--import', 'ops/releases/production-recipient.asc'], check=True, capture_output=True)
    keys = subprocess.check_output(gpg + ['--with-colons', '--list-keys'], text=True)
    fingerprints = [line.split(':')[9] for line in keys.splitlines() if line.startswith('fpr:')]
    if not fingerprints or fingerprints[0] != RECIPIENT:
        raise ValueError('Owner backup recipient mismatch')
    if any(line.startswith('sec:') for line in subprocess.check_output(gpg + ['--with-colons', '--list-secret-keys'], text=True).splitlines()):
        raise ValueError('The build runner must never have the owner receiver private key')
    settings = {'package': 'shop.wassla.business', 'alias': 'wasla-upload', 'storePassword': password,
                'keyPassword': password, 'certificateSha256': fingerprint}
    archive = io.BytesIO()
    with tarfile.open(fileobj=archive, mode='w') as tar:
        tar.add(store, arcname='wasla-upload.p12')
        data = json.dumps(settings).encode()
        member = tarfile.TarInfo('signing.json'); member.size = len(data); member.mode = 0o600
        tar.addfile(member, io.BytesIO(data))
    subprocess.run(gpg + ['--yes', '--trust-model', 'always', '--cipher-algo', 'AES256', '--recipient', RECIPIENT,
                          '--encrypt', '--output', str(backup)], input=archive.getvalue(), check=True, capture_output=True)
    manifest = {'package': 'shop.wassla.business', 'certificateSha256': fingerprint, 'recipientFingerprint': RECIPIENT,
                'encryptedBackupSha256': hashlib.sha256(backup.read_bytes()).hexdigest(),
                'sourceCommit': os.environ['GITHUB_SHA'], 'workflowRun': os.environ['GITHUB_RUN_ID'],
                'keyType': 'PKCS12 RSA-3072 upload key', 'registeredWithGooglePlay': False,
                'backupFormat': 'openpgp-tar-v1', 'plaintextBackupUploaded': False}
    (destination / 'upload-key-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    with open(os.environ['GITHUB_ENV'], 'a') as output:
        for name, value in [('WASLA_BUSINESS_STORE_FILE', str(store)), ('WASLA_BUSINESS_STORE_PASSWORD', password),
                            ('WASLA_BUSINESS_KEY_ALIAS', 'wasla-upload'), ('WASLA_BUSINESS_KEY_PASSWORD', password)]:
            output.write(name + '=' + value + '\n')
    print('First upload key prepared; backup is encrypted to the pinned owner recipient. No Play upload performed.')


if __name__ == '__main__':
    main()
