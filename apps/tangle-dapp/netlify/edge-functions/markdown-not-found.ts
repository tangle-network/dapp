// A path ending in .md that is not a real file would otherwise get the app's
// HTML page with status 200 from the catch-all rule in public/_redirects, and
// an agent asking for a Markdown copy would read that page as the answer.
// Netlify's _redirects cannot match a suffix, so this function asks for the
// normal response and turns the HTML fallback into a plain 404. A real .md
// file in public/ is served unchanged.
type Context = { next: () => Promise<Response> };

export default async (_request: Request, context: Context) => {
  const response = await context.next();
  const contentType = response.headers.get('content-type') ?? '';

  if (!contentType.startsWith('text/html')) {
    return response;
  }

  return new Response('Not found\n', {
    status: 404,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=0, must-revalidate',
    },
  });
};

export const config = { pattern: '^/.+\\.md$' };
