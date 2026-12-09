import assert from "node:assert/strict";
import { isDanglingFragment, writeSpokenEmails } from "../veda-voice-text.ts";

// E-mail said aloud or spelled out → written.
const cases: Array<[string, string]> = [
  ["send it to premsai688 at gmail dot com", "send it to premsai688@gmail.com"],
  ["export to premsai 688 at gmail dot com", "export to premsai688@gmail.com"],
  ["p r e m s a i 6 8 8 at gmail dot com", "premsai688@gmail.com"],
  ["email is prem dot sai at netopsys dot in", "email is prem.sai@netopsys.in"],
  ["mail it to premsai688 at the rate gmail dot com", "mail it to premsai688@gmail.com"],
  ["send to premsai688 at gmail", "send to premsai688@gmail.com"],
  ["premsai688 @ gmail . com", "premsai688@gmail.com"],
  ["contact is info at acme dot com dot sg", "contact is info@acme.com.sg"],
];
for (const [said, want] of cases) assert.equal(writeSpokenEmails(said), want, said);

// Not an address: left alone.
for (const keep of [
  "meet at 5 pm", "look at the invoice", "open the invoice at the top", "premsai688@gmail.com",
  "we are at the office", "stock at warehouse one",
]) assert.equal(writeSpokenEmails(keep), keep, keep);

// A request cut off before its object waits for the rest.
for (const cut of ["Open the.", "open the", "go to", "Create a", "show me", "take me to", "search for", "open"]) {
  assert.equal(isDanglingFragment(cut), true, cut);
}
for (const whole of ["open payroll", "open the payroll page", "hello", "yes", "save it", "go back", "open that", "Prem Sai"]) {
  assert.equal(isDanglingFragment(whole), false, whole);
}
console.log("veda-voice-text tests passed");
