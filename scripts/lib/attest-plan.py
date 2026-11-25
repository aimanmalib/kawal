"""Builds the attestation plan from saved token reports (used by scripts/attest-tokens.sh).

Each report is the JSON of GET /v1/token/<address>. Its reportHash is checked here before anything is sent:
the HTTP-only fields are removed, the rest is written as canonical JSON (keys sorted at every depth, no spaces)
and hashed with `cast keccak`, as the API does. A report whose hash does not match stops the run.
Reports are grouped by block, because KawalAttest.attestBatch records one block for the whole batch.

    python3 -I attest-plan.py <reports-dir> > plan.tsv     one line per block: block, subjects, verdicts, hashes
"""
import json
import os
import subprocess
import sys

HTTP_ONLY = ("reportHash", "checkedAt", "cached", "verdictLabel", "attestation")


def canonical(report):
    body = {k: v for k, v in report.items() if k not in HTTP_ONLY}
    body["reasons"] = [{k: v for k, v in r.items() if k != "text"} for r in body["reasons"]]
    return json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def keccak(text):
    out = subprocess.run(["cast", "keccak"], input=text.encode(), capture_output=True, check=True)
    return out.stdout.decode().strip()


def main(folder):
    groups = {}
    for name in sorted(n for n in os.listdir(folder) if n.endswith(".json")):
        report = json.load(open(os.path.join(folder, name)))
        got = keccak(canonical(report))
        if got != report["reportHash"]:
            sys.exit(f"{report['token']}: reportHash {report['reportHash']} does not match the report ({got})")
        if report["verdict"] not in (1, 2, 3):
            sys.exit(f"{report['token']}: verdict {report['verdict']} is not 1, 2 or 3")
        groups.setdefault(report["block"], []).append(report)
    for block in sorted(groups):
        rows = groups[block]
        cols = [[r["token"] for r in rows], [str(r["verdict"]) for r in rows], [r["reportHash"] for r in rows]]
        print("\t".join([str(block)] + ["[" + ",".join(c) + "]" for c in cols]))


if __name__ == "__main__":
    main(sys.argv[1])
