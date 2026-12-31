export function pdfResponse(pdf: Buffer, name: string, mode: "inline" | "attachment") {
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf", "cache-control": "private, no-store", "x-robots-tag": "noindex",
      "content-disposition": `${mode}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
}
