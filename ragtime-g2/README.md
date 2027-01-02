# Ragtime Lines (Even G2)

Even Hub plugin for running Father's lines on Even Realities G2 glasses.

- Package: `com.thomasharris.ragtimelines`
- Version: `0.1.0`
- Phone fallback: https://carbonbased83.github.io/lift-coach/ragtime/

The copyrighted script is not included. Load a `.txt` file or paste the text in the plugin's phone screen. The Groq key is entered there once and stored on the device only.

## Develop

```
npm install
npm test
npm run dev
evenhub-simulator http://localhost:5173
```

## Pack

```
npm run build
evenhub pack app.json dist -o ragtime-lines.ehpk --sdk-ver 0.0.16
```

Upload the `.ehpk` at Even Hub, promote it to Beta, confirm the tester account is Active, then install from Me → Beta tester.
