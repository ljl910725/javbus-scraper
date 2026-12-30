import { describe, expect, it } from "vitest";
import {
  attachIncomingToGroups,
  extractOfflineLinks,
  filterSkippedEntries,
  normalizePushEntries,
  parseBatchCodes,
  parseLinkMeta,
} from "./format";

describe("format utilities", () => {
  it("parses and deduplicates batch codes across newlines and commas", () => {
    expect(parseBatchCodes("SSNI-730, ipx-177\nssni-730；MEYD-921\n ")).toEqual([
      "SSNI-730",
      "ipx-177",
      "MEYD-921",
    ]);
  });

  it("extracts unique magnet and ed2k links from messy text", () => {
    const raw =
      "hello magnet:?xt=urn:btih:AAA111&dn=SSNI-730, and ed2k://|file|IPX-177.mp4|5368709120|0123456789ABCDEF0123456789ABCDEF|/ again magnet:?xt=urn:btih:aaa111&dn=SSNI-730";
    expect(extractOfflineLinks(raw)).toEqual([
      "magnet:?xt=urn:btih:AAA111&dn=SSNI-730",
      "ed2k://|file|IPX-177.mp4|5368709120|0123456789ABCDEF0123456789ABCDEF|/",
    ]);
  });

  it("parses filename and size from ed2k and magnet links", () => {
    expect(
      parseLinkMeta("ed2k://|file|IPX-177-C.mp4|5368709120|0123456789ABCDEF0123456789ABCDEF|/")
    ).toEqual({
      title: "IPX-177-C.mp4",
      size: "5.00 GB",
    });

    expect(
      parseLinkMeta("magnet:?xt=urn:btih:ABCDEF123456&dn=SSNI-730%204K&xl=10737418240")
    ).toEqual({
      title: "SSNI-730 4K",
      size: "10.00 GB",
    });
  });

  it("attaches incoming push metadata and filters only checked skip groups", () => {
    const entries = normalizePushEntries({
      items: [
        { code: "IPX-177", link: "magnet:?xt=urn:btih:1111", title: "IPX-177 4K 中字", size: "11.2GB" },
        { code: "SSNI-730", link: "magnet:?xt=urn:btih:2222", title: "SSNI-730 HD", size: "4.5GB" },
        { code: "ABP-999", link: "magnet:?xt=urn:btih:3333", title: "ABP-999", size: "3.1GB" },
      ],
    });
    const groups = [
      {
        code: "IPX-177",
        codes: ["IPX-177"],
        links: ["magnet:?xt=urn:btih:1111"],
        files: [{ name: "IPX-177.mp4", path: "/v/IPX-177.mp4", root: "/v", size: 4294967296 }],
      },
      {
        code: "SSNI-730",
        codes: ["SSNI-730"],
        links: ["magnet:?xt=urn:btih:2222"],
        files: [{ name: "SSNI-730-C.mp4", path: "/v/SSNI-730-C.mp4", root: "/v", size: 5368709120 }],
      },
    ];
    const enriched = attachIncomingToGroups(groups, entries);
    expect(enriched[0].incoming?.[0]).toMatchObject({ title: "IPX-177 4K 中字", size: "11.2GB" });
    expect(enriched[1].incoming?.[0]).toMatchObject({ title: "SSNI-730 HD", size: "4.5GB" });

    const { remaining, skippedCount } = filterSkippedEntries(entries, [enriched[1]]);
    expect(skippedCount).toBe(1);
    expect(remaining.map((e) => e.code)).toEqual(["IPX-177", "ABP-999"]);
  });
});
