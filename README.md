<div align="center">
  <img src="public/icon-128.png" alt="" width="88">
  <h1>Argo Order</h1>
  <p><strong>One parts list for every FRC vendor.</strong><br>Add parts from the vendor sites you already use, then fill each vendor's cart when it's time to order.</p>
  <p>
    <a href="https://order.argofrc.com/demo/">Try the demo</a> ·
    <a href="https://order.argofrc.com">Website</a> ·
    <a href="#install">Install</a> ·
    <a href="#contributing">Contribute</a>
  </p>
  <img src="server/public/hero.webp" alt="The Argo Order panel open beside a vendor's product page" width="860">
</div>

## Features

- **Add from the page you're on.** Product pages, search results, option pickers and vendor carts all get an Add to Argo Order button. Options, quantity, price and stock come with the part.
- **See the whole order at once.** Keep several carts, group them by vendor, subteam or priority, and see quantity pricing and fees in the totals. Undo is one click away.
- **Fill the real cart.** Argo Order puts a vendor's parts in that vendor's own cart, replacing what is there or adding to it. You check out with the vendor as usual.
- **Find the same part somewhere else.** Compare a part with matching parts from other vendors and swap it with one click.
- **Share a link.** Anyone can open the order in a browser, with or without the extension. The link follows your changes until you freeze it.
- **Bring your spreadsheet.** Import CSV, Excel or pasted rows. Export to CSV, Excel, the clipboard or a Google Sheet that follows the order, in the columns your team already uses.

| Add | Compare and swap |
| --- | --- |
| ![Adding a part from a product page](server/public/clips/add.webp) | ![Swapping a part for the same one from another vendor](server/public/clips/swap.webp) |
| **Send to cart** | **Share** |
| ![Sending parts to a vendor's cart](server/public/clips/send.webp) | ![Copying a share link and opening the shared order](server/public/clips/share.webp) |

## Supported vendors

| FRC | General |
| --- | --- |
| AndyMark | Amazon |
| CTR Electronics | DigiKey |
| Limelight Vision | Grainger |
| REV Robotics | Home Depot |
| Swerve Drive Specialties | Lowe's |
| SWYFT Robotics | McMaster-Carr |
| The Thrifty Bot | Mouser |
| West Coast Products | Pololu |
| | Powerwerx |

## Install

Install [Argo Order from the Chrome Web Store](https://chromewebstore.google.com/detail/argo-order/dicnneaepnhbgcdjeekhhnliofellehg).

To build it from source instead, you need [Node.js](https://nodejs.org) 22.19 or newer and Chrome 148 or newer.

```sh
git clone https://github.com/njw3995/argo-order.git
cd argo-order
npm install
npm run build
```

Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick `.output/chrome-mv3`.

Shared links use the server at order.argofrc.com. To use your own, put its address in a `.env` file before you build, such as `WXT_SHARE_URL=http://localhost:8787`.

## Development

| Command | What it does |
| --- | --- |
| `npm run dev` | Opens Chrome with the extension and rebuilds on every change |
| `npm test` | Runs the unit tests |
| `npm run compile` | Checks types |
| `npm run build` | Builds to `.output/chrome-mv3` |
| `npm run zip` | Packs the build for the Chrome Web Store |

Argo Order is built with [WXT](https://wxt.dev), React and TypeScript.

### Project layout

```
entrypoints/
  content.ts           buttons, bubble and Quick Cart on vendor pages
  panel/               the full order: list, editing, compare, import and export
  popup/               settings
  background.ts        talks to tabs, keeps shared links up to date
  share.content.ts     import buttons on a shared link
  sheets.content.ts    marks and reloads carts in Google Sheets
  crawl/               reads vendor catalogs for Compare
src/
  vendors.ts           everything specific to one vendor
  model.ts             carts, parts, prices and totals
  send.ts              filling vendor carts
  spec.ts              deciding which parts are truly the same
  share.ts, files.ts, csv.ts, catalog.ts, store.ts
server/
  worker.ts            shared links, the API, admin page and policies
  public/              homepage
  demo/                the demo at /demo
tests/                 unit tests, with saved vendor pages in fixtures/
```

### How vendors work

Each vendor is one object in `src/vendors.ts`. It says which addresses belong to the vendor, how to read a product and a cart from the page, where the buttons go, and how to fill the cart. Six vendors run on Shopify and share one `shopify()` function, so most of them are a few lines.

## Share server

Shared links are served by a small [Cloudflare Worker](https://workers.cloudflare.com) in `server/`. Each shared cart has its own storage under a random id, and only the browser that made a link can change it. Sharing needs no account, name or email.

```sh
cd server
npm install
npm run dev        # http://localhost:8787
```

To run your own, put your domain in `server/wrangler.toml` and run `npm run deploy`. Set the password for `/admin` with `npx wrangler secret put ADMIN`.

The demo runs the extension's own screens on saved copies of vendor pages. Those copies belong to the vendors and are not in this repo. `server/demo/save.mjs` saves a fresh set, and `npm run demo` builds the demo from it.

## API

Another app, such as an inventory system, can read and make shared carts.

Reading needs no key:

```sh
curl https://order.argofrc.com/c/<id>.json
curl https://order.argofrc.com/c/<id>.csv
```

Making a cart needs an API key, which the server's owner creates at `/admin`. Email [argofrc@gmail.com](mailto:argofrc@gmail.com) for one.

```sh
curl -X POST https://order.argofrc.com/c \
  -H 'Content-Type: application/json' \
  -H 'X-Api-Key: argo_...' \
  -d '{"cart":{"name":"Need to order","items":[{"vendor":"wcp","sku":"WCP-0783","name":"Flanged bearing","qty":6}]}}'
```

Only `name` is required for a part. `vendor`, `sku`, `qty`, `url`, `price` (in cents), `subteam`, `priority` and `notes` are used when given. The vendor is one of `amazon`, `andymark`, `ctre`, `digikey`, `grainger`, `homedepot`, `limelight`, `lowes`, `mcmaster`, `mouser`, `pololu`, `powerwerx`, `rev`, `sds`, `swyft`, `ttb` or `wcp`; leave it out for a part from anywhere else. A subteam is `Design`, `Mechanical`, `Electrical`, `Software`, `Marketing` or `General`, and a priority is `Urgent`, `High`, `Medium` or `Low`.

The reply is `{"id":"...","key":"..."}`. Open `https://order.argofrc.com/c/<id>` with the extension to add the parts to an order. Send `key` in the `Authorization` header to replace the cart (`PUT /c/<id>`, same body) or delete it (`DELETE /c/<id>`).

## Contributing

Bug reports and pull requests are welcome. For a part that reads or sends wrong, open an issue with the link to its page.

Before you open a pull request, run `npm test` and `npm run compile`, and try the change on the vendor's real site. Vendor fixes should come with a test, using a trimmed copy of the page in `tests/fixtures`.

Two parts count as the same only when model, size and spec all match. `tests/fixtures/pairs.json` lists pairs that must and must not match.

## License

Copyright © 2026 Nick Wight. Released under the [GNU General Public License v3.0](LICENSE).

Argo Order is not affiliated with any vendor or with *FIRST*. Vendor names and logos belong to their owners.
