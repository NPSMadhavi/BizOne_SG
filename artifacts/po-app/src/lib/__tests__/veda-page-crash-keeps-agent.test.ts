// After saving a sales order the assistant "turned off" and gave no greeting on wake. The merge of
// 16 Dec removed the page error boundary (a page crash then unmounted the whole app, the panel
// with it) and added a silent reload for stale page files after a deploy (ending the voice session).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../../App.tsx", import.meta.url), "utf8");
// Each page renders inside its own boundary, so the shell and the assistant panel stay mounted.
assert.match(app, /return <PageErrorBoundary key=\{location\}><Page \/><\/PageErrorBoundary>;/);
assert.match(app, /static getDerivedStateFromError\(\)/);
// The update reload tells the panel, which explains and offers to turn voice back on.
assert.match(app, /sessionStorage\.setItem\("veda:reloaded-for-update", "1"\);\s*window\.location\.reload\(\);/);
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /sessionStorage\.getItem\("veda:reloaded-for-update"\) === "1"/);
assert.match(panel, /The app reloaded to load its latest version\./);
// The panel is mounted by the shell, outside every page.
const shell = readFileSync(new URL("../../components/layout/shell.tsx", import.meta.url), "utf8");
assert.match(shell, /<AgentPanel \/>/);

console.log("veda-page-crash-keeps-agent: ok");
