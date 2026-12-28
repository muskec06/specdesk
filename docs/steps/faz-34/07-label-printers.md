# Phase 34 / 07 — Labels for label printers

**Goal:** A label comes out of a label printer sharp and at its size.

**Tasks**

- A print view of a label also as ZPL (203 and 300 dpi) beside the PDF: texts, lines, barcodes and QR codes as the printer draws them; `specdesk print --format zpl` and a button.
- Letters beyond ASCII; a text that does not fit is cut as in the PDF. Compared with the PDF by a renderer in the tests, as there is no printer here.

**Done when:** the label of the repair shop as ZPL has every text and code of the PDF; the docs say it was not tried on a printer.

**Out of scope:** sending to a printer over the network; other languages than ZPL.
