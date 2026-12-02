// Relative Location: behind Heroku's router request.url carries an internal host.
export function GET() {
  return new Response(null, { status: 302, headers: { Location: "/westmount-draft.html#season" } });
}
