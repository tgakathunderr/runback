# Building a game

`export` turns a project into something people can play. Run it in the Runback folder:

```sh
node bin/runback.js export --as windows --project ../my-game
```

Without `--as` you get the web page. Results go into the project's `dist` folder.

| `--as` | What you get | State in this beta |
|---|---|---|
| *(nothing)* | One HTML file that runs in a browser, also without a connection | Tested in Microsoft Edge |
| `app` | A folder for a website with HTTPS. Phones, tablets and computers can install it, and then it works offline | Tested in Microsoft Edge on Windows |
| `windows` | One `.exe`. It has to be built on Windows and shows the game through Microsoft Edge | Tested |
| `mac` | A Mac app in a `.tar.gz` | **Experimental:** never run on a Mac |
| `linux` | A program in a `.tar.gz` | **Experimental:** never run on a Linux desktop |
| `android` | A project for Android Studio | **Experimental:** never compiled |
| `ios` | A project for Xcode 15 or newer on a Mac | **Experimental:** never compiled |

If you try an experimental build, please report what happened.

## Before you publish

- **Name and icon.** The icon is a picture of the first scene. `"icon": "a-sprite"` in `runback.json` chooses another.
- **Identifier.** Set `"id": "com.example.mygame"` in `runback.json` before you put a game in an app store. It can't change afterwards.
- **Signing.** Runback doesn't sign programs. Without a certificate of your own, Windows and macOS warn people before the first start.
- **Check.** `node bin/runback.js check --project ../my-game` should say `PASS`.

## Online games

People on one computer can play together without any setup. To play over the internet, somebody has to run the host:

```sh
node bin/runback.js host --project ../my-game
```

It answers only to your own computer. `--open` also lets other devices in your network in. For the internet, put it behind a web server with HTTPS, and name its address in `runback.json` so that the other builds find it:

```json
"server": "wss://play.example.com"
```

There are no builds for PlayStation, Switch or Xbox. Their makers only give the kits for that to licensed developers.
