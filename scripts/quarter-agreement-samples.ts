/** Writes unsigned sample copies of Quarter's service agreement, one for a company and one for an individual: `bun scripts/quarter-agreement-samples.ts <folder>`. */
import { mkdirSync, writeFileSync } from "node:fs";
import { QUARTER_SIGNER, agreementBody, signerOf, type AgreementParty } from "../src/lib/quarter-agreement";
import { agreementPdf } from "../src/server/rails/agreement-pdf";

const out = process.argv[2] ?? "/tmp/quarter-agreement";
const samples: [string, AgreementParty][] = [
  ["Quarter-Agreement-Company-Sample.pdf", { kind: "company", legal_name: "Your Company Limited", reg_number: "RC 1234567", address: "12 Example Street, Ikeja, Lagos State, Nigeria", signer_name: "Full Name", signer_title: "Director" }],
  ["Quarter-Agreement-Individual-Sample.pdf", { kind: "individual", legal_name: "Your Full Name", address: "12 Example Street, Ikeja, Lagos State, Nigeria" }],
];
mkdirSync(out, { recursive: true });
for (const [file, party] of samples) {
  const pdf = agreementPdf({ number: null, signedOn: null, body: agreementBody(party), quarter: { ...QUARTER_SIGNER }, you: { ...signerOf(party), signature: null }, record: [] });
  writeFileSync(`${out}/${file}`, pdf);
  console.log(file, pdf.length);
}
