import unittest
from prepare_first_upload_key import run_contains_bundle, validate_bootstrap


class FirstUploadGuard(unittest.TestCase):
    def setUp(self):
        self.environment = {'CONFIRM_NEW_UPLOAD_KEY': 'true', 'GITHUB_REPOSITORY': 'AWABOMER124/stitcha', 'GITHUB_REF': 'refs/heads/main'}

    def test_owner_confirmation_and_trusted_main_are_required(self):
        for name, value in [('CONFIRM_NEW_UPLOAD_KEY', 'false'), ('GITHUB_REPOSITORY', 'someone/fork'), ('GITHUB_REF', 'refs/heads/feature')]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                validate_bootstrap(dict(self.environment, **{name: value}))

    def test_existing_configuration_or_prior_bundle_blocks_key_rotation(self):
        for name in ['WASLA_BUSINESS_KEYSTORE_BASE64', 'WASLA_BUSINESS_STORE_PASSWORD', 'WASLA_BUSINESS_KEY_ALIAS', 'WASLA_BUSINESS_KEY_PASSWORD']:
            with self.subTest(name=name), self.assertRaises(ValueError):
                validate_bootstrap(dict(self.environment, **{name: 'already-configured'}))
        with self.assertRaises(ValueError):
            validate_bootstrap(self.environment, previous_bundle=True)

    def test_confirmed_first_upload_has_no_key_generation_side_effect(self):
        self.assertIsNone(validate_bootstrap(self.environment))

    def test_expired_artifacts_and_failed_cleanup_cannot_reenable_bootstrap(self):
        self.assertTrue(run_contains_bundle([{'conclusion': 'success'}], []))
        self.assertTrue(run_contains_bundle([{'conclusion': 'failure', 'steps': [{'name': 'Build signed first Google Play app bundle', 'conclusion': 'success'}]}], []))
        self.assertTrue(run_contains_bundle([], [{'name': 'wasla-business-first-play-bundle', 'expired': True}]))
        self.assertFalse(run_contains_bundle([{'conclusion': 'skipped'}], []))


if __name__ == '__main__':
    unittest.main()
