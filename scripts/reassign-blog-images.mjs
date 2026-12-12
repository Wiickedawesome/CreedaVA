#!/usr/bin/env node
/**
 * Replace every image in every blog post with a reviewed catalogue photo.
 *
 * WHY: the generated bodies carried images chosen by a live Unsplash search on
 * a business phrase. Measured 2026-12-12: "virtual assistant" returned a photo
 * of a green pencil and "ready grow contact" returned a Hindu shrine with a
 * Ganesha statue. The alt text was invented too — the model described pictures
 * it had never seen.
 *
 * Every photo here was reviewed as a contact sheet before being assigned, and
 * every alt text below describes what is actually in the frame.
 *
 * USAGE: node scripts/reassign-blog-images.mjs [--apply]
 */

import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const PROJECT = "creeda-va";
const APPLY = process.argv.includes("--apply");

const catalogue = JSON.parse(readFileSync("/tmp/pool/cands.json", "utf8"));
const photo = (index) => {
  const entry = catalogue[index];
  if (!entry) throw new Error(`no catalogue entry at ${index}`);
  return entry;
};
const url = (index) => `https://images.unsplash.com/${photo(index).slug}?w=1200&h=675&fit=crop&auto=format&q=80`;

/**
 * post slug → cover index, then [photo index, alt text, caption] per body image.
 * Alt text describes the frame; the caption says why it is in this article.
 */
const PLAN = {
  "true-cost-diy-admin-bad-math": {
    cover: 0,
    body: [
      [5, "Hands typing on a laptop keyboard", "Every hour the founder types is an hour not spent selling."],
      [26, "Hands writing in an open notebook with a pen", "Writing the work down is what makes the true cost visible."],
      [31, "Coffee cup beside an open notebook on a wooden desk", "The work that never appears on an invoice still costs money."],
      [36, "Person at a desk on a video call", "Founder tax: the calls nobody else can take."],
    ],
  },
  "creedava-right-choice": {
    cover: 16,
    body: [
      [2, "Woman in a white shirt working at a laptop", "A dedicated assistant works your queue, not a shared one."],
      [21, "Woman wearing a headset at a computer", "One person who knows your business, not a ticket in a pool."],
      [41, "People seated around a table in a meeting", "BPO handoffs move work between desks; a dedicated VA keeps it."],
      [11, "Minimal desk with an open laptop", "The comparison that matters is who owns the outcome."],
    ],
  },
  "boost-growth-integrate-bi-daily-va-dashboard": {
    cover: 13,
    body: [
      [6, "Hands resting on a laptop keyboard", "Numbers only help if someone opens them every morning."],
      [39, "Laptop showing a video call with several people", "Review the dashboard together, weekly, out loud."],
      [28, "Person writing at a desk with a laptop beside them", "The metric that changes a decision earns its place on the page."],
      [33, "Mug of coffee beside a laptop and notebook", "A daily habit, not a quarterly report."],
    ],
  },
  "stop-being-busy-start-growing-time-audit": {
    cover: 25,
    body: [
      [3, "Woman working at a laptop with a notebook beside her", "Two days of honest logging exposes where the week went."],
      [30, "Coffee cup next to an open notebook", "Track in blocks, not in minutes; the pattern is the point."],
      [18, "Two people talking across a table", "Some of the load only appears when someone else describes it."],
      [4, "Woman at a desk writing with a laptop in front of her", "The audit ends with a list, not a feeling."],
    ],
  },
  "january-reset-operational-support-new-year": {
    cover: 10,
    body: [
      [27, "Open notebook with a handwritten page and a pen", "Five steps, written down, so the reset survives February."],
      [34, "White cup of coffee on a wooden table beside a notebook", "Start with the task you dread; that is the one to hand over first."],
      [38, "Woman sitting at a desk on a video call", "The onboarding call is where the handover actually happens."],
      [12, "Desk with an open laptop, papers and a pen", "A clean desk is the result, not the method."],
    ],
  },
  "human-va-vs-ai-assistant-creedava-hybrid": {
    cover: 7,
    body: [
      [20, "Woman wearing a headset looking at a computer screen", "Judgement is the part a model cannot hold accountable."],
      [44, "Colleagues working together at a table with laptops", "The hybrid model: software drafts, a person decides."],
      [8, "Hands typing on a laptop keyboard seen from above", "Automation is fastest where the rules never change."],
      [14, "White desk with a laptop, notebook and a small plant", "The split is task by task, not tool by tool."],
    ],
  },
  "ready-to-grow-contact-creedava-virtual-assistants-today": {
    cover: 1,
    body: [
      [15, "People seated around a table in a meeting", "The first conversation is about what you want off your plate."],
      [22, "Woman with a headset taking a call at her desk", "Coverage that does not stop when you close the laptop."],
      [29, "Person writing notes in a notebook beside a laptop", "Your first week is documented, not improvised."],
      [37, "Laptop showing a video conference grid", "Distributed by design, reachable on your hours."],
    ],
  },
  "bilingual-real-time-support-client-retention": {
    cover: 24,
    body: [
      [42, "Colleagues collaborating around a table", "Retention is built in the ordinary handoffs, not the big saves."],
      [9, "Laptop and notebook on a desk with plants", "Response time is the first thing a client feels."],
      [19, "Group of people in discussion around a table", "Bilingual cover changes who can be served without a delay."],
      [43, "Two people working together at a laptop", "The account history lives with a person, not a queue."],
    ],
  },
};

const figures = (entries) =>
  entries
    .map(
      ([index, alt, caption]) =>
        `<figure><img src="${url(index)}" alt="${alt}"><figcaption>${caption}</figcaption></figure>`,
    )
    .join("\n");

/**
 * Insert figures before spread-out sections.
 *
 * The contract forbids opening a body with a figure and forbids two figures
 * back to back, so the slots start at the second heading and step by two.
 */
function withFigures(body, entries) {
  const withoutOld = body.replace(/<figure[\s\S]*?<\/figure>\s*/g, "");
  const headings = [...withoutOld.matchAll(/<h2[\s>]/gi)].map((match) => match.index);
  const slots = headings.filter((_, index) => index >= 1 && index % 2 === 1);

  let html = withoutOld;
  entries.forEach((entry, position) => {
    const slot = slots[position];
    if (slot === undefined) return;
    html = `${html.slice(0, slot)}${figures([entry])}\n${html.slice(slot)}`;
    // Every insertion shifts later offsets, so re-locate them.
    const shift = figures([entry]).length + 1;
    for (let later = position + 1; later < slots.length; later++) slots[later] += shift;
  });
  return html;
}

function token() {
  const value = execFileSync("gcloud", ["auth", "print-access-token"], { encoding: "utf8" }).trim();
  if (!value.startsWith("ya29.")) throw new Error("unexpected token prefix");
  return value;
}

async function main() {
  const auth = token();
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/blog?pageSize=100`,
    { headers: { Authorization: `Bearer ${auth}` } },
  );
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);

  let changed = 0;
  for (const doc of data.documents ?? []) {
    const slug = doc.fields?.slug?.stringValue;
    const plan = PLAN[slug];
    if (!plan) {
      console.log(`skip (no plan): ${slug}`);
      continue;
    }

    const body = doc.fields?.content?.stringValue ?? "";
    const updated = withFigures(body, plan.body);
    const cover = photo(plan.cover);
    const figureCount = (updated.match(/<figure>/g) || []).length;

    console.log(
      `${slug.padEnd(52)} cover=${cover.slug.slice(0, 26)} figures=${figureCount} credit=${cover.credit}`,
    );
    for (const [index, alt] of plan.body.map(([i, a]) => [i, a])) {
      console.log(`    ${photo(index).slug.slice(0, 30).padEnd(32)} ${alt}`);
    }

    if (!APPLY) continue;

    const params = new URLSearchParams();
    for (const field of ["content", "featuredImage", "featuredImageCredit"]) {
      params.append("updateMask.fieldPaths", field);
    }
    const write = await fetch(`https://firestore.googleapis.com/v1/${doc.name}?${params}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        fields: {
          content: { stringValue: updated },
          featuredImage: { stringValue: url(plan.cover) },
          featuredImageCredit: {
            mapValue: {
              fields: {
                name: { stringValue: cover.credit },
                url: { stringValue: `${cover.profile}?utm_source=creedava&utm_medium=referral` },
              },
            },
          },
        },
      }),
    });
    const result = await write.json();
    if (result.error) throw new Error(`${slug}: ${result.error.message}`);
    changed += 1;
  }

  console.log(`\n${APPLY ? "updated" : "would update"}: ${changed || Object.keys(PLAN).length} post(s)`);
  if (!APPLY) console.log("dry run — pass --apply to write");
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
