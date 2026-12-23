# MP Widgets CSRF Fix

Fixes the MinistryPlatform widget error **"There was an error creating your registration"** (and other widget forms that fail to submit) for visitors whose internet connection changes while they're on the page.

## The problem

MP widgets get a security token (a CSRF token) when the page loads and reuse it for up to 30 minutes. The token contains the visitor's IP address, so the server rejects the submission if that address has changed. That happens a lot:

- iPhones and Macs using **iCloud Private Relay**, which can send each connection out a different address
- Phones moving between **Wi-Fi and cellular**
- **VPNs** and security apps
- A page left open for a long time before submitting

The visitor just sees a generic error, and it keeps failing until they reload the page. If people have told you registration "sometimes doesn't work," especially from iPhones, this is a likely cause.

## The fix

This script gets a fresh token right before each widget submission and sends it with the request. If the server still rejects it, the script gets a new token and tries once more. It doesn't change any MP widget code, and it only touches widget submissions to your MP server.

## Install

Add one line to your website's `<head>`, **above** your MP widget scripts (`MPWidgets.js`):

```html
<script src="https://cdn.jsdelivr.net/gh/Dream-City-Church/mp-widgets-csrf-fix@1/mp-widgets-csrf-fix.js"></script>
```

That's it. The script finds your MP address from the `MPWidgets.js` tag already on the page.

### Updates

The `@1` in that link means you always get the newest 1.x version, so fixes reach your site without you changing anything. A new version can take several hours to show up, because the CDN caches which version is newest. A future 2.0 that changes how the script works won't load until you change the link yourself.

If you'd rather control exactly when your site changes, use a specific version instead, such as `@1.1.0`, and update the link when you're ready. All versions are listed under [Releases](https://github.com/Dream-City-Church/mp-widgets-csrf-fix/releases).

On WordPress, put the line wherever your theme or a header-scripts plugin adds code to every page. Put it on every page that has MP widgets (events, forms, groups, giving), not just one.

If your widgets are loaded some other way, tell the script your MP address:

```html
<script src="https://cdn.jsdelivr.net/gh/Dream-City-Church/mp-widgets-csrf-fix@1/mp-widgets-csrf-fix.js"
        data-mp-host="https://my.yourchurch.org"></script>
```

## Check that it's working

On a page with MP widgets, open your browser's developer console (F12 on Windows, Option+Command+I on a Mac) and type:

```js
mpCsrfFix.status()
```

You should see `active: true` and your MP address under `mpHosts`. After someone submits a widget, the counters show how many fresh tokens it fetched and how many retries it made.

## Notes

- Works with self-hosted and MP-hosted sites, and with or without Cloudflare.
- Safe to remove at any time. Your widgets just go back to their normal behavior.

## This is a workaround

The script works around how MP builds widget tokens. It doesn't fix the cause. A visitor's IP address isn't a reliable way to identify them anymore, because phones, privacy features and VPNs change it all the time. The token should be tied to something that stays the same for the whole visit, like the browser session.

We've asked MinistryPlatform to make that change on the Idea Board. If your church uses MP widgets, please add your vote:

**[Bind widget CSRF tokens to the session instead of the visitor's IP](https://customer.ministryplatform.com/idea/board/27/widgets/27684)**

Once MP fixes it, you can remove this script.
