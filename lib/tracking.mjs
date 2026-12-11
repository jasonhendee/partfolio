// Turns what the owner typed in an order's tracking field into links to each carrier's tracking page.
// The carrier is recognized from the number's format; anything else goes to a tracker that covers
// most carriers.

const enc = encodeURIComponent;
const CARRIERS = [
  { name: 'UPS', test: /^1Z[0-9A-Z]{16}$/, url: (n) => `https://www.ups.com/track?tracknum=${enc(n)}` },
  { name: 'USPS', test: /^(9[1-5]\d{18,20}|[A-Z]{2}\d{9}US)$/, url: (n) => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${enc(n)}` },
  { name: 'Japan Post', test: /^[A-Z]{2}\d{9}JP$/, url: (n) => `https://trackings.post.japanpost.jp/services/srv/search/direct?searchKind=S004&locale=en&reqCodeNo1=${enc(n)}` },
  { name: 'FedEx', test: /^(\d{12}|\d{15})$/, url: (n) => `https://www.fedex.com/fedextrack/?trknbr=${enc(n)}` },
  { name: 'DHL', test: /^\d{10}$/, url: (n) => `https://www.dhl.com/us-en/home/tracking/tracking-express.html?submit=1&tracking-id=${enc(n)}` },
];
const ANY = { name: 'Track', url: (n) => `https://parcelsapp.com/en/tracking/${enc(n)}` };

// "1Z999AA10123456784, 1234567890" to [{ number, carrier, url }], one per number.
export function trackingLinks(text) {
  return String(text ?? '')
    .split(/[\s,;]+/)
    .map((raw) => raw.trim().toUpperCase())
    .filter(Boolean)
    .map((number) => {
      const carrier = CARRIERS.find((c) => c.test.test(number)) ?? ANY;
      return { number, carrier: carrier.name, url: carrier.url(number) };
    });
}
