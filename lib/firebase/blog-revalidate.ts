/**
 * Ask the server to expire the blog caches after a publish, edit or delete.
 *
 * `/news` and `/news/[slug]` are ISR plus an `unstable_cache` entry (300 s
 * each); without this hint a change can stay invisible for up to 5 minutes.
 *
 * Best-effort: the pages also revalidate on their own timer, so a failed hint
 * costs a few minutes of lag, never the save.
 */
export async function revalidateBlog(slug: string): Promise<void> {
  try {
    await fetch("/api/admin/revalidate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug }),
    });
  } catch {
    // The 300 s revalidate still picks the change up.
  }
}
