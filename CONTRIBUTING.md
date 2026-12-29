# Contributing

A good contribution starts with the exact line KeepMine should leave alone.

1. Create a minimal synthetic case. Avoid private logs. Include a case in which the edit is rejected, superseded or ambiguous.
2. Test the shared modules with Node.js 20+ and Git. Run the following from the repository root.

~~~sh
npm run check
~~~

3. Include the rebuilt docs/index.html if browser code changes. The builder embeds all code and the licensed Geist subset. It also calculates the script hash for the page's content policy. Opening the resulting file must work offline.
4. For UI or export changes, run the optional Python browser tests with Playwright installed.

~~~sh
python -m playwright install chromium firefox webkit
python tests/browser.py chromium firefox webkit
~~~

The parser consumes data, never commands. Keep file access in the Node adapter, leave the working tree and index unchanged, and show a clear reason when evidence is insufficient. A new adapter should have both positive fixtures and negative controls. State which client versions you tested.
