# Buldee phone app (iPhone and Android)

The app is a native shell (Capacitor 9) that opens https://buldee.ai full screen.
Every change to the website shows up in the app right away: no app update needed.

What the app adds on top of the website (all in `public/app-bridge.js`):
- **Excel downloads** open the phone's share sheet (Save to Files, Excel, Mail, Drive).
- **Take off web views** open full screen inside the app with a Close button.
- **Stripe** (save card / add funds) opens in an in-app browser and returns to the app
  through the `buldee://stripe-return` link, finishing the same way the website does.
- **Android back button** closes an open view first.
- App icon, splash screen, offline page.

The website itself can also be installed without any store: open buldee.ai on the phone,
then Share > Add to Home Screen (iPhone) or menu > Install app (Android).

## Builds

- **Android test build:** every pull request that touches `app/` runs the "Android app"
  GitHub Action. Open the run and download `buldee-debug-apk`, then install it on an
  Android phone (allow "install unknown apps").
- **Store builds** need a Mac with Xcode (iPhone) and Android Studio (Android):

```
cd app
npm ci
npx cap sync          # needs Node 24+
npx cap open ios      # Xcode: Product > Archive > Distribute to App Store Connect
npx cap open android  # Android Studio: Build > Generate Signed App Bundle (.aab) > upload to Play Console
```

Icons and splash screens come from `app/assets/` (`npm run assets` regenerates them).

## What the owner needs for the stores

| | Apple App Store | Google Play |
|---|---|---|
| Account | Apple Developer Program, $99 / year, as an organization (needs a D-U-N-S number for the company) | Google Play Console, $25 once, as an organization |
| App id | `ai.buldee.app` | `ai.buldee.app` |
| Listing | Name, subtitle, description, keywords, support URL, privacy policy URL, screenshots (6.9" iPhone, 13" iPad) | Short + full description, privacy policy URL, feature graphic 1024x500, phone screenshots, Data safety form |
| Review | Test login for the reviewer (the site gate and a Buldee account) | Closed test with 12 testers for 14 days for new personal accounts (organization accounts skip this) |

Things the reviewers look at:
- **Apple guideline 4.2 (minimum functionality):** an app that is only a website can be
  rejected. The share-sheet downloads, in-app take off viewer and native Stripe return
  help; camera upload of site photos and push notifications when a run finishes would help more.
- **Payments:** Buldee sells AI runs used inside the app, which Apple may treat as digital
  services that must use in-app purchase. In the US, apps may link out to a web payment
  page; elsewhere Apple may require in-app purchase. Decide before submitting.
- **Site gate:** the private-testing login (middleware.ts) also shows in the app. Give the
  reviewers the username and password, or turn the gate off at launch.
- **Account deletion:** both stores require a way to delete an account from inside the app.
