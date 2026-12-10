# Saudi Source Engine — Native iOS

This directory contains the native SwiftUI app, separate from the existing Next.js website.

## Current milestone
- Native SwiftUI shell for iPhone.
- Arabic right-to-left interface.
- Reads the source catalogue and latest scan results from the existing API.
- Keeps the current website and its deployment untouched.

## Build
The Xcode project is generated from `project.yml` using XcodeGen:

```sh
brew install xcodegen
cd ios
xcodegen generate
xcodebuild -project SaudiSourceEngine.xcodeproj -scheme SaudiSourceEngine -sdk iphonesimulator -configuration Debug -derivedDataPath build build
```

## Backend
The app reads from:
`https://saudi-source-engine.vercel.app/api/sources`

The existing cloud-backed scan endpoints are not enabled in the native app yet. Before enabling scan actions, the server endpoints must enforce authenticated access; secrets must never be embedded in the iOS app.

## Device installation
A simulator build does not install on a physical iPhone. Physical-device installation requires a valid Apple signing/provisioning route. TestFlight/App Store distribution requires Apple Developer Program membership.
