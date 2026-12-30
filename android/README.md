# Pi for Android

Opens your Pi as an app. Pi's interface is a web page, so everything you or your plugins change in it shows here at once;
what surrounds it is native:

- No address bar, no page zoom, no browser menus. The page fills the screen and keeps clear of the bars and the cutout.
- The page moves with the keyboard, gives way under the Back gesture, and gives a tick where a switch would.
- Starting, scanning a code, signing in and being offline are native screens, each moving into the next.
- A phone that folds keeps the page and what was typed when it opens, closes or changes scale. Half folded, the native
  screens part at the crease, and the page is told where it is.
- It opens where you left it, waits for the network and comes back by itself.
- Widgets for the Inbox, the usage limits and any space, each with a Refresh button.
- Dictation, over any app once Pi is the phone's assistant: words are written down on the phone and go to a bot by
  themselves. Tap them to change them first, or copy them instead. Its settings are under Bot settings in Pi, or hold Pi's icon and press Dictation.
- It can send your notifications and Health Connect to your Pi, once you connect them there.
- Files from Pi go to Downloads. Links to elsewhere open in your browser. The microphone asks first.

The Blocklings plugin hands it out: open your Pi on the phone, press your name,
then **Phone → Get the Android app**.

It needs Android 11 or later. Notifications come over Google's push service, encrypted for the phone, also while
the app is closed. A phone without Google's services needs a [UnifiedPush](https://unifiedpush.org) app for them.

## Install

Open the downloaded `Pi.apk`. Android asks once whether your browser may install apps. Then make a link in Pi on your
computer (your name → **Phone**) and scan its code with the app.

## Build

`scripts/build-android.sh`, with JDK 21 and the Android SDK, tests it and puts it at `assets/pi.apk`, which the plugin
gives out.

The speech library is no part of this repository's history: `scripts/fetch-speech.sh` gets it from the release
`speech-292e0172` and checks it. It is [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0) as its own CI
built it at 292e0172, with [ONNX Runtime](https://github.com/microsoft/onnxruntime) 1.32.0 (MIT). Its next release that loads both models takes its
place. Recording, telling speech from silence and the live words come from
[Open WhisperFlow](https://github.com/Shixuuu/open-whisperflow) (Apache-2.0). The models are downloaded by the phone.

A release is signed with the key named in `~/.config/pi-pocket/signing.properties` (`file`, `password`, `alias`). Keep
that folder: Android takes an update only when it is signed with the same key. Without it the APK is unsigned.

## How it is put together

`Stage.kt` has every state of the app and the one function that changes them. `Cover.kt` draws the native screens,
`PiPage.kt` holds the page, `Alerts.kt` shows what is pushed, `Bridge.kt` speaks Pi Roam's host bridge,
`Widgets.kt` keeps the widgets up to date, `WidgetDrawing.kt` and `SpacePictures.kt` draw them, `SpaceChoice.kt` asks which
space one shows, `PhoneLink.kt` sends what the phone tells of itself, `NotificationReader.kt` and `Health.kt` read it,
`PhoneWork.kt` says when, `PhoneDesk.kt` answers the page about it, `Fold.kt` says where the phone is folded,
`assets/shell.js` takes browser habits away from the page, and `MainActivity.kt` joins them with the phone. Only your
Pi's own address is ever opened in the app.
