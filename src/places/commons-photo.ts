const COMMONS = "https://commons.wikimedia.org";
const FILE_PAGE = "/wiki/File:";
const IMAGE_PATH = "/wiki/Special:FilePath/";
const LICENSES: Readonly<Record<string, string>> = {
  "CC BY 2.0": "licenses/by/2.0/",
  "CC BY 3.0": "licenses/by/3.0/",
  "CC BY 4.0": "licenses/by/4.0/",
  "CC BY-SA 2.0": "licenses/by-sa/2.0/",
  "CC BY-SA 3.0": "licenses/by-sa/3.0/",
  "CC BY-SA 4.0": "licenses/by-sa/4.0/",
  CC0: "publicdomain/zero/1.0/",
  "CC0 1.0": "publicdomain/zero/1.0/",
};

export function commonsLicenseUrl(license: string): string | undefined {
  return Object.hasOwn(LICENSES, license)
    ? `https://creativecommons.org/${LICENSES[license]}`
    : undefined;
}

function commonsFilename(value: string, prefix: string): string | undefined {
  const url = URL.parse(value);
  if (
    url?.origin !== COMMONS ||
    url.username ||
    url.password ||
    !url.pathname.startsWith(prefix)
  )
    return undefined;
  const name = url.pathname.slice(prefix.length);
  return /^[^/]+\.(?:jpe?g|png)$/i.test(name) && !/%2f|%5c/i.test(name)
    ? name
    : undefined;
}

export function commonsImageUrl(page: string): string | undefined {
  const name = commonsFilename(page, FILE_PAGE);
  return name && `${COMMONS}${IMAGE_PATH}${name}?width=960`;
}

export function commonsFilePage(image: string): string | undefined {
  const name = commonsFilename(image, IMAGE_PATH);
  return name && `${COMMONS}${FILE_PAGE}${name}`;
}

export function isOpenCommonsLicense(
  license: string,
  publishedUrl: string | null,
): boolean {
  const canonical = commonsLicenseUrl(license);
  if (!canonical) return license === "Public domain" && publishedUrl === null;
  const published = publishedUrl && URL.parse(publishedUrl);
  return (
    !!published &&
    ["https:", "http:"].includes(published.protocol) &&
    published.host === "creativecommons.org" &&
    !published.username &&
    !published.password &&
    (published.pathname + "/").startsWith(new URL(canonical).pathname)
  );
}
