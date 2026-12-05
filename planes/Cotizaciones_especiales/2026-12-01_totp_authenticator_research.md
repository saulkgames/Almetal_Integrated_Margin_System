# Authenticator Apps and TOTP — Customer Brief

## Executive summary

Authenticator apps such as Google Authenticator, Microsoft Authenticator, and Authy can generate short-lived one-time codes using the standardized TOTP algorithm. NetSuite can verify such a code on the server before completing an approval, but this would be a custom, approval-specific feature—not a Google Authenticator integration or a verified native per-approval NetSuite feature.

This feature is intentionally excluded from the initial special-quotations release. The approval flow should be designed so that a future TOTP check can be inserted before the transaction changes from Pending Approval to Approved.

## What is TOTP?

TOTP stands for **Time-Based One-Time Password**. The app and the server each hold the same secret for one user. They combine that secret with the current time to calculate a short code. Both sides independently calculate the expected code; the server does not ask Google for a code and does not receive a push notification from Google Authenticator.

The standard uses a time step, commonly 30 seconds. A code is valid only for a short time window. The same setup works with compatible authenticator apps because they implement the same standard.

### Simple example

1. An approver enrolls their authenticator app by scanning a QR code from a trusted NetSuite enrollment page.
2. The app begins displaying changing codes, for example `123456` in this illustrative example. This is not a real code or secret.
3. The approver opens a Pending Approval transaction, selects **Approve**, and enters the current code.
4. A server-side verifier checks the code and the user's authorization. Only if both checks pass does the approval proceed.

The app's login code and the NetSuite user's password are separate credentials. A code should never be stored in a transaction, log, or URL.

## Enrollment and approval lifecycle

### Enrollment

- Generate a unique, unpredictable secret for each approver.
- Show the secret once as a QR code or provide an equivalent secure setup method.
- Ask the user to enter one initial code to prove that enrollment succeeded.
- Store the secret in protected storage with tightly limited access.
- Support disabling/re-enrolling an account when a device is lost or replaced.

### Approval

- Confirm the current user appears in the configured approver list (Administrator criterion removed on 2026-12-04).
- Ask for that user's current TOTP code.
- Verify it on the server before changing approval status.
- Record the approver, transaction, time, and result—but never the code or secret.
- Reject a previously accepted code and limit repeated incorrect attempts.

## NetSuite technical feasibility

Oracle documents `N/crypto` HMAC operations for server-side SuiteScript. That supplies an important cryptographic building block. It does not provide a complete ready-made TOTP approval product. A custom implementation would still need to correctly handle TOTP's time counter, HMAC output, code truncation, secret encoding, verification windows, and replay prevention, then test against published RFC test vectors.

No native Google Authenticator per-approval integration was verified in the reviewed sources. The app is the code generator; NetSuite is the verifier.

## Dependencies and operating requirements

| Area | Requirement |
|---|---|
| User enrollment | Individual setup flow and identity confirmation |
| Secret generation | Cryptographically strong unique secret per user |
| Secret storage | Encryption/protection at rest, restricted permissions, key-management plan |
| Enrollment display | Secure QR provisioning or another trusted method; do not send secrets to an untrusted QR service |
| Approval UI | Code-entry step integrated into the approval action |
| Server verification | TOTP implementation using the server-side crypto module |
| Abuse controls | Attempt limits, code replay protection, short acceptance window, audit |
| Recovery | Lost-device, replacement, disable, and re-enrollment procedure |
| Support | User setup instructions and clock-drift troubleshooting |
| Testing | RFC test vectors, wrong/expired/reused codes, enrollment and recovery tests |

## Security and usability trade-offs

**Potential benefits**

- Adds a second confirmation at the sensitive approval action.
- Uses broadly available authenticator apps rather than a special hardware token.
- Can be added without redesigning the approval state machine if verification remains a separate step.

**Costs and risks**

- Requires enrollment, secure secret storage, recovery, permission design, testing, and user support.
- A lost or replaced phone can prevent approvals until recovery is completed.
- Time drift can cause valid users to be rejected; accepting a wider time window reduces security.
- TOTP codes can be phished or relayed. TOTP is not phishing-resistant.
- A custom implementation becomes an authentication component that must be maintained and reviewed.

If the requirement is to protect all NetSuite sign-ins, evaluate the organization's existing NetSuite MFA or identity-provider policy separately. A per-approval TOTP check is a narrower control and is not a substitute for account-level MFA.

## Recommendation

Do not include TOTP in the first special-quotations release. First deliver the approval workflow with server-side authorization and audit. Ask the customer whether an extra code at each approval is required. If the answer is yes, approve a separate design slice covering secret storage, enrollment, recovery, anti-replay, lockout, and security testing before implementation.

## Customer decision questions

1. Must every approver enter a code for every approval, or is account-level MFA sufficient?
2. Which authenticator apps are acceptable?
3. Who enrolls approvers and handles lost-device recovery?
4. What is the approved secret-storage and key-management approach?
5. Should an approver be locked out after repeated incorrect codes, and who can restore access?
6. Is the added approval time and ongoing support burden acceptable?

## Sources

- IETF RFC 6238, *TOTP: Time-Based One-Time Password Algorithm*: https://www.rfc-editor.org/rfc/rfc6238
- Oracle NetSuite SuiteScript `N/crypto` Module: https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_4358549582.html
- Oracle NetSuite custom SuiteFlow approval routing: https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2396465.html

This brief is a technical feasibility summary, not a security certification or an implementation design.
