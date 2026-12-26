# MeterPair

[Open MeterPair](https://peterkuo.github.io/meter-pair/) · [More apps](https://peterkuo.github.io/webApps/)

**Zero-OCR, 100% local dual-period utility meter comparison card generator** for landlords, tenants, and property managers. Instead of error-prone OCR on glaring or curved meter glass, MeterPair overlays **your previous-period reading strip** above a **0.1 red-digit mask**, lets you snap and enter the current reading, and outputs a crisp stacked **dual-period PNG evidence card** ready for LINE or messaging apps.

## Why no OCR?

Automatic meter OCR frequently misreads digits under glass glare, dim utility closets, tilted angles, or half-turned roller wheels — causing unnecessary billing disputes. MeterPair keeps the verification deterministic and human-readable:

1. **Pick room & align** — the room's previous cropped digit strip floats right above the viewfinder box, paired with an optional **0.1 red-digit mask** matching Taiwan electricity, water, and gas meters.
2. **Capture & enter reading** — snap the aligned strip and type the current reading. MeterPair uses exact integer-scaled arithmetic to calculate usage and total amount, and warns if the reading is lower than the previous period (with an explicit **Meter replaced / reset** option).
3. **Save & share** — store the record locally in IndexedDB (it becomes next period's overlay guide) and share or download a 1080px stacked PNG evidence card or copy a plain-text billing summary.

## Key features

- **No camera needed to try**: includes an interactive **Demo meter** (electric, water, and gas roller styles with adjustable dials and simulated glare) right on load.
- **iOS fill-light & native camera/photo fallback**: iOS Safari blocks web pages from controlling the rear flash. Use **Fill light** for a pure white-frame screen glow, or **Camera / Photo** to shoot with the native system camera or pick an existing photo from your library and drag/pinch-zoom the digits into the alignment box.
- **Multi-room local storage & backup**: manage rooms/meters, rates, rounding, and history in **IndexedDB** (with automatic localStorage/memory fallback). Export or restore a full **JSON backup** package anytime.
- **100% local privacy**: photos and readings never leave your device. No external APIs, accounts, CDNs, or uploads.

## Page views

On the official site, [GoatCounter](https://www.goatcounter.com/help/privacy) counts online page visits under the fixed path `/meter-pair/`. The request uses a fixed title and a random cache buster. It excludes URL parameters, fragments, room names, meter photos, readings, and user actions. Local previews, offline launches, and downloaded files skip counting.

## Updates and offline use

Browser tabs check for a new release each time you open or reload the page. An installed app keeps a separate copy. Use **? → Check for updates and install** in the installed app to upgrade it. If you have an unsaved capture in progress, reopen the app after saving. Both modes work offline from their last complete copy.

With the page focused, press Ctrl+S, ⌘S, or **? → Download offline HTML** to save a standalone single-file copy. The saved HTML stays fixed on that version even when online; download it again for updates.

For iPhone and iPad, use Safari’s Share menu and **Add to Home Screen**. For Android phones and tablets, open Chrome’s menu and choose **Install** or **Add to Home screen**.

## Languages

Automatic uses the browser’s primary language (falling back to English if unsupported). Full UI in English, Traditional Chinese (`繁體中文`), and Simplified Chinese (`简体中文`), plus localized core labels across all 18 supported languages.

## Version history

Open **? → Version history** while online to open or download earlier verified releases in isolated storage.

## Development

Use Node.js 22.15+ or 24+ and Git. Run from the project root:

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

Open [the local preview](http://127.0.0.1:4173/). Check `tools/directory-names.json` before publishing with `node tools/publish.mjs`.

## Author and license

I write under the pen name TaiOne, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

[MIT License](LICENSE) · [Handoff](docs/HANDOFF.md)
