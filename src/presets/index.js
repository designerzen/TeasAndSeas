// The list of contracts that ship with the app.
// To add one, drop a text file in this folder and describe it here.

const files = import.meta.glob('./*.txt', { query: '?url', import: 'default', eager: true })

const list = [
    { id: 'hackathon', file: 'tc-full.txt', title: 'Hackathon T&C’s', group: 'origin', note: 'The one that started it all' },
    { id: 'hackathon-short', file: 'tc-stripped.txt', title: 'Hackathon T&C’s (shouty bit)', group: 'origin', note: 'Just the capital letters' },
    {
        id: 'apple-weapons', file: 'apple-weapons.txt', title: 'Apple: no nuclear weapons',
        note: 'App Store licence highlights · Paraphrased',
        source: 'https://www.apple.com/legal/internet-services/itunes/us/terms.html', sourceLabel: 'Apple’s original terms'
    },
    {
        id: 'aws-zombies', file: 'aws-zombies.txt', title: 'Amazon: zombie apocalypse',
        note: '2022 Lumberyard terms · Paraphrased',
        source: 'https://assets.applytosupply.digitalmarketplace.service.gov.uk/g-cloud-13/documents/92220/734351886925613-terms-and-conditions-2022-04-29-2305.pdf',
        sourceLabel: 'Archived AWS terms (PDF)'
    },
    {
        id: 'van-halen-rider', file: 'van-halen-rider.txt', title: 'Van Halen: no brown M&Ms',
        note: '1982 tour rider highlights · Paraphrased',
        source: 'https://www.thesmokinggun.com/backstage/hall-fame/van-halen-82', sourceLabel: 'Original rider scans'
    },
    {
        id: 'gamestation-soul', file: 'gamestation-soul.txt', title: 'Gamestation: your immortal soul',
        note: '2010 April Fools prank · Paraphrased',
        source: 'https://www.webwire.com/ViewPressRel.asp?aId=114956', sourceLabel: 'Retailer’s campaign announcement'
    },
    {
        id: 'purple-wifi', file: 'purple-wifi.txt', title: 'Purple WiFi: 1,000 hours of service',
        note: '2017 small-print experiment · Paraphrased',
        source: 'https://www.prnewswire.co.uk/news-releases/purple-22000-sign-up-to-clean-loos-in-return-for-free-wifi-634220293.html',
        sourceLabel: 'Provider’s experiment announcement'
    },
    {
        id: 'steam-licence', file: 'steam-licence.txt', title: 'Steam: licensed, not owned',
        note: 'Subscriber agreement highlights · Paraphrased',
        source: 'https://store.steampowered.com/subscriber_agreement/', sourceLabel: 'Steam’s original agreement'
    },
    {
        id: 'mit-licence', file: 'mit-licence.txt', title: 'MIT: do almost anything',
        note: 'Software licence highlights · Paraphrased',
        source: 'https://opensource.org/license/mit', sourceLabel: 'Original MIT licence'
    },
    {
        id: 'creative-commons-sharealike', file: 'creative-commons-sharealike.txt', title: 'Creative Commons: share alike',
        note: 'CC BY-SA 4.0 highlights · Paraphrased',
        source: 'https://creativecommons.org/licenses/by-sa/4.0/', sourceLabel: 'Official licence summary and legal code'
    },
    { id: 'record-deal', file: 'record-deal.txt', title: 'Record deal', group: 'fiction', note: 'Fictional, sadly familiar' },
    { id: 'social-app', file: 'social-app.txt', title: 'Social app terms', group: 'fiction', note: 'Fictional' },
    { id: 'tenancy', file: 'tenancy.txt', title: 'Tenancy agreement', group: 'fiction', note: 'Fictional' },
    { id: 'fair-freelance', file: 'fair-freelance.txt', title: 'Fair freelance agreement', group: 'fiction', note: 'Fictional, how it could be' },
    { id: 'brexit', file: 'brexit.txt', title: 'Brexit', note: 'Draft withdrawal agreement. Bring snacks' }
]

// Presets are shown under these headings, in this order.
// A preset without a group is real small print
export const groups = [
    { id: 'real', title: 'Real small print' },
    { id: 'fiction', title: 'Made up, sadly familiar' },
    { id: 'origin', title: 'Where it started' }
]

export const presets = list
    .map(preset => ({ group: 'real', ...preset, url: files[`./${preset.file}`] }))
    .filter(preset => preset.url)
