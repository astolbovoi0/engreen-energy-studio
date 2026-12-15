/** Only public price / solar lookups need cross-origin reads from the static client.
 * Never grant credentials, set cookies, or echo an arbitrary Origin.
 */
const pagesOrigin = 'https://astolbovoi0.github.io';

export function lookupResponse(request: Request, response: Response): Response {
  response.headers.append('Vary', 'Origin');
  if (request.method === 'GET' && request.headers.get('Origin') === pagesOrigin) {
    response.headers.set('Access-Control-Allow-Origin', pagesOrigin);
  }
  return response;
}
