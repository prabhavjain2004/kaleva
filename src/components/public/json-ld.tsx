import * as React from "react";

/**
 * Structured data for search engines (Tech_4.1.4). The object is built on the server from validated fields. Angle brackets are
 * escaped so no value can close the script element.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  // eslint-disable-next-line react/no-danger -- server-built JSON with "<" escaped, the standard way to embed JSON-LD
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
