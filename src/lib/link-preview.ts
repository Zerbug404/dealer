// The programs chat and social apps use to fetch a link and draw its preview. WhatsApp's own
// browser names itself like any phone browser; only its preview tool starts with "WhatsApp/".
const previewTools =
  /^WhatsApp\/|facebookexternalhit|facebookcatalog|meta-externalagent|meta-externalfetcher|Twitterbot|TelegramBot|Slackbot|Slack-ImgProxy|LinkedInBot|Discordbot|SkypeUriPreview|Iframely|Embedly|redditbot|Pinterestbot|Applebot|Googlebot|bingbot/i;

export function isLinkPreview(userAgent: string | null): boolean {
  return userAgent !== null && previewTools.test(userAgent);
}
