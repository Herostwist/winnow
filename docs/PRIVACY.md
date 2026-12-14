# Winnow privacy

**Short version:** Winnow has no servers, no analytics, no accounts and no remote code.
With the built-in model (the default) it makes **no network requests at all**: the model is
a file inside the extension and runs in the browser. Only if you set up a model server does
Winnow talk to one address, the one **you** entered, which is normally on your own computer.

## What leaves the browser

| Destination | When | What is sent |
|---|---|---|
| Nothing | Built-in model only (the default) | Nothing |
| Your configured model server (default `http://127.0.0.1:8000/v1`) | Only if you choose "server" in Settings → Model (when Winnow judges a region or lists the server's models), or press **Refresh list** or **Test connection** there, or look for a server on the welcome page | Short descriptions of candidate regions (below), the page's hostname, title and language, and your API key as a `Bearer` header if you set one |

Winnow rejects redirects for both the model list and classification requests. A saved
API key belongs to the configured server address. If you switch addresses, you can
enter a separate key. Saving it replaces the previous key. The built-in model, scripts
and all classifier weights come with the extension.

If you point Winnow at a server on another machine, page descriptions go to that machine.
Over plain `http://`, other devices on the network can read them too. The settings page
warns for addresses outside localhost and the numeric loopback ranges.

## What a region description contains

For each candidate region:

- its size and rough position;
- up to 160 characters of its visible text, with URLs removed (and up to 160 characters of
  nearby text, such as the heading of the list it sits in);
- an ad label, if one is visible;
- **hostnames** of its links and frames, never full URLs, paths or query strings;
- the title and host of a frame inside it (for example "YouTube video player");
- image alt text;
- a few CSS class tokens;
- how it compares with neighbouring items.

Inside each frame on the page, Winnow's script makes a short report of counts and yes/no
facts about the frame (its size, link counts, whether it has a "why this ad" icon or player
controls). It holds no text, URLs or hostnames, goes only to Winnow's own service worker and
the page's Winnow script, and is never sent to a model server. If a hidden offer changes,
Winnow checks for publisher links, form fields and player controls so it can restore
content that replaces the offer. Nested frames can also report the presence of those
features. Link destinations and form values are never included in the report. On a page in "Never run on",
a frame only asks the service worker whether to report, with a message that carries nothing
about the page, and then does nothing.

If you hide a floating player, the selected frame can tell Winnow that new controls
have appeared, such as a form replacing the video. This check also runs for saved
player hides in Manual mode. It uses a temporary identifier and a yes or no signal.
It sends no control names, field values or URLs. It does not start an ad scan.

The built-in model reads the same description inside the browser. Server requests also
carry the page's **hostname**, its **title** (first 120 characters) and
its **language** attribute, as context. Regions that a code rule settles first (dialogs,
navigation, forms, players and other things that must never be hidden) are never described to
any model. The built-in model then scores every other region, inside the browser. A model
server is asked only about regions that also have structural evidence of being an ad (a
disclosure label, an ad frame, or links to another site); the rest are settled in the page
without a request.

After a pop-up hide, Winnow checks whether you can still use the page. It can
check focus, caret movement and whether the site cancelled an edit. It does not
collect the values you type. It does not read site cookies or site storage, or
take screenshots of the page.

## What is stored, and where

| Data | Where | Leaves the machine? |
|---|---|---|
| Settings and site rules | `chrome.storage.local` | No. Winnow never uses `storage.sync`. |
| Your corrections ("Not an ad", "Hide something Winnow missed") | `chrome.storage.local` (`userRules`): the site, a content signature (a hash of the region's text, label and hosts), a structural shape and path, the first 80 characters of its text so you can recognise it, and an expiry date (180 days). For a hidden pop-up also whether it was the whole or a part. Listed and removable in Settings → Your corrections. | No |
| What you have been told | `chrome.storage.local` (`welcomed`, `toldRules`, `appliedRules`): that the welcome page was opened, which rules Winnow has already said it could not apply, and on how many visits a pop-up rule was applied (counted to four). | No |
| API key | `chrome.storage.local`, in a separate key. It is read by the service worker (to call the server) and by Winnow's own settings and welcome pages (to show and edit it). It is never given to content scripts or web pages. | Only to your model server |
| What your server accepts | `chrome.storage.local` (`compat`): the server address, model name and which optional request fields it rejected, so the next request uses a shape that works. Expires after a day. | No |
| Per-tab counters | `chrome.storage.session` (cleared when the browser closes) | No |
| **Label log** (off by default) | IndexedDB in the extension's own origin. Each record holds a region description, the model's verdict and your corrections. | Only if you export it yourself (Settings → Label log → Export JSONL) |

You can clear the label log from Settings. Removing the extension deletes everything above.

## What Winnow does *not* do

- It does not block network requests. Ads and trackers still load, and they can still
  collect data before Winnow hides them. Winnow hides ads; it doesn't protect your privacy
  from them.
- It does not send data to its authors or anyone else.
- Its model was trained, during development, on labels from local and cloud models that
  were shown only public web pages' content (region text, descriptions and screenshots).
  Nothing from your browser is ever part of that, and the extension contacts none of them.
- It does not change pages beyond adding and removing its own `data-winnow` attributes, an
  overlay element, and (rarely) inline styles it can undo, except for a pop-up you chose to hide.
  For that it also closes the site's dialog, and takes away what the pop-up did to the page: the
  attributes that switch the page off (`inert`, `aria-hidden`) and the styles that blur it, dim it
  or stop it scrolling. It may hide a fixed box with opacity, visibility and `inert` to
  preserve its dimensions. It briefly scrolls by a few pixels and back. The site can notice
  this movement. Winnow watches for blocked clicks, keystrokes, scrolling and touch
  gestures on that page. If the site intercepts a button click, Winnow briefly
  watches for changes near the button to tell whether it worked. Winnow does not
  record what you type or replay your actions. It can restore the pop-up when
  an action appears blocked. **Undo**, **Show it again** and **Remove rule** reverse Winnow's
  changes. A site can make other changes that only reloading the page will clear.

## Permissions

See the [README](../README.md#permissions-and-why) for a list of each permission and why
Winnow needs it.
