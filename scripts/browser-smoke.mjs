// Build-time proof that the shared browser starts as the runtime user, so a
// broken container is caught while the image is built instead of at the first
// sign-in. Uses the real module, not a bare launch, so the flags and HOME
// handling are the ones that will actually run.

import { browserDoc, browserStats, closeBrowser } from "../server/browser.mjs";

const page = "data:text/html,<title>ok</title><p id=probe>ready</p>";

try {
  const first = await browserDoc(page, { marker: null });
  if (!first.html.includes("ready")) throw new Error("browser returned an empty document");
  const second = await browserDoc(page, { marker: null }); // context reuse, warm instance
  if (!second.html.includes("ready")) throw new Error("browser broke on the second page");
  console.log(`browser ok — ${JSON.stringify(browserStats())}`);
} catch (err) {
  console.error(`browser smoke test failed: ${err?.message || err}`);
  process.exitCode = 1;
} finally {
  await closeBrowser();
}
