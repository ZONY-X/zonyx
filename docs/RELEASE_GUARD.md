# ZONYX production releases

Publish from the current main branch, not a previously deployed branch or build. Bring approved work onto main and compare the candidate against the commit serving www.gozonyx.com. Revert a proven offending commit rather than promoting a stale branch. Verify guest booking, the active processor, and Admin → ZONYX Pay before changing the production alias.

Vercel runs the release guard before Vite to block missing checkout wiring. Run the guest booking and admin processor browser tests with synthetic data before a checkout release. After publishing, verify the public domain serves the reviewed commit, then smoke-test the guest entry from the ad and the admin status read without making real payments.

A build check cannot protect against manually promoting an older artifact that did not contain the check. Monitor the public alias and guest route separately. Restore CI billing and make the full browser suite a required production check once it reliably runs.
