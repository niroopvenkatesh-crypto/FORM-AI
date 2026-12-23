# FORM AI · Step 14

## Run locally

Extract the entire archive into its own folder. Install Node.js 24 and double-click `start.bat` or run `node server.js` next to `package.json`. Open http://localhost:3000. Runtime dependencies are included in Node. The app creates an empty member database on first run.

To upgrade, stop every previous instance, back up its entire data folder, then copy only fitlog.sqlite and any matching -wal and -shm files together into the new data folder before starting. Keep the backup private. Roll back by restoring that backup with the prior app. The first migration brings older tables up to the baseline. The second adds account tables, revocation triggers and indexes. The server checks foreign keys before committing and refuses future schema versions.

## Account and recovery

Open **Account → Save a recovery key** while signed in. Store the key privately outside the app. A replacement invalidates the old key. Use **Forgot password?** on the login screen to enter the key within one year. Password changes and resets end existing sessions and revoke outstanding keys and codes. Account deletion requires the password and the word DELETE. Database backups remain separate.

Email is optional. Set RESEND_API_KEY and FORM_MAIL_FROM in the server environment with an authorized Resend sender and restart. Do not commit these values. **Account** then offers verification. Only verified addresses can receive password resets. Codes expire in 15 minutes. Without email or a saved key there is no self-service recovery for a signed-out member. The automated tests use an in-process test inbox.

## HTTPS deployment on one machine

By default the listener is local and ignores forwarded client identity. For an HTTPS deployment, terminate TLS at a local reverse proxy. Set FORM_PUBLIC_ORIGIN to the exact HTTPS origin without a trailing slash, such as https://fitness.example.org. Set FORM_PROXY_SECRET to a private random value of at least 32 characters. Run the app on loopback. The proxy must redirect HTTP to HTTPS and overwrite the following incoming headers before forwarding to FORM.

| Header | Value supplied by the proxy |
| --- | --- |
| Host | Public host including the port if nonstandard |
| X-Forwarded-Proto | https |
| X-Real-IP | Single original client IP obtained by the proxy |
| X-Form-Proxy | Same secret as FORM_PROXY_SECRET |

Pass through the browser Origin header. Keep the secret out of logs and responses. HTTPS mode requires an exact origin for API writes and enables Secure cookies and one-year HSTS. Test the real domain, TLS, sender and proxy configuration before deployment. The included tests simulate the local proxy hop.

Sessions last seven days. Login allows five attempts per normalized email and ten per client address per minute. Successful attempts count. SQLite shares sessions and counters across processes using the same local database. To run multiple instances use distinct PORT values from the same folder behind the proxy. Use one host and a local disk. Writes and some other operations still use synchronous SQLite. This limits write throughput.

## History and verification

A read-only worker handles workout and meal history. GET /api/logs defaults to 24 items, accepts limit up to 100 and uses the returned next value as before. Weekly totals cover the entire week. GET /api/archive returns up to 14 active days and eight saved weeks. Append its next query string after a question mark to continue. A null next ends pagination.

Run `npm test`, `npm run test:load` and `npm run evaluate` with Node 24. For development use `npm ci`, `npm run lint`, `npm run format:check` and `npm run test:ui` with Google Chrome or CHROME_PATH pointing to a compatible Chrome executable. Run checks in a clean local environment with deployment variables unset. The GitHub workflow runs these checks on pushes and pull requests.

## Model results

The fixed KNN model covered 28 of 61 later sets and predicted 19 of those 28 within two reps. Rolling KNN uses earlier completed days as more data becomes available. It reached 25 of the same 28 and 36 of all 41 eligible rolling predictions within two reps. The observed rep range shown for weight-only estimates describes matching examples. It is not a prediction interval.

| Weight-only KNN history | Eligible sets | Within two reps | MAE | 90th percentile absolute error |
| --- | ---: | ---: | ---: | ---: |
| Hevy | 747/907 | 668/747 | 1.19 | 2.5 |
| Fitness App | 854/959 | 433/854 | 2.69 | 6.5 |

An experimental XGBoost ranking objective yielded precision at five of 20.00%, 65.20% and 31.55% on Hevy, High Intensity and Fitness App. The existing ranker achieved 20.27%, 64.68% and 34.63% respectively and remains in use. These comparisons reuse previously examined histories. Exercise recurrence does not measure workout quality. Fatigue remains a workload rule with daily member feedback. Independent new records are needed to establish improvements across lifters. See [the prior evaluation](STEP13.md) for split details and the import format.
