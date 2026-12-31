import path from "node:path";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { ReportContent } from "./report";
import { shownSections } from "./sections";
import { longDate } from "./time";

const dir = path.join(process.cwd(), "assets/fonts");
const family = (name: string, file: string) =>
  Font.register({ family: name, fonts: [400, 700].map((w) => ({ src: path.join(dir, `${file}-${w}-normal.ttf`), fontWeight: w })) });
family("Latin", "noto-sans-latin");
family("LatinExt", "noto-sans-latin-ext");
family("Ethiopic", "noto-sans-ethiopic-ethiopic");
Font.registerHyphenationCallback((word) => [word]);

const ink = "#17292f", muted = "#52666d", line = "#ccd6d9", brand = "#0c5468";
const s = StyleSheet.create({
  page: { fontFamily: ["Latin", "Ethiopic", "LatinExt"], fontSize: 10.5, lineHeight: 1.5, color: ink, paddingTop: 44, paddingBottom: 60, paddingHorizontal: 52 },
  brand: { fontSize: 17, fontWeight: 700, color: brand, lineHeight: 1.3 },
  sub: { color: muted, marginBottom: 18 },
  facts: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: line, paddingVertical: 10, marginBottom: 6 },
  row: { flexDirection: "row", marginVertical: 1.5 },
  label: { width: 96, color: muted },
  value: { flex: 1, fontWeight: 700 },
  heading: { fontSize: 12, fontWeight: 700, color: brand, marginTop: 13, marginBottom: 3 },
  footer: { position: "absolute", top: 795, left: 52, right: 52, fontSize: 8.5, lineHeight: 1.2, color: muted, textAlign: "center" },
  draft: { position: "absolute", top: 330, left: 90, fontSize: 120, fontWeight: 700, color: "#e4eaec", transform: "rotate(-30deg)" },
});

function ReportPdf({ c, draft }: { c: ReportContent; draft: boolean }) {
  const rows: [string, string][] = [
    ["Date", longDate(c.date)], ["Visit type", c.visitType], ["IRO", c.iroName], ["Location", c.location], ["Prepared by", c.preparedBy],
  ];
  return (
    <Document title={`${c.iroName}, ${longDate(c.date)}`} author={c.preparedBy} creator="AFORS">
      <Page size="A4" style={s.page}>
        {draft && <Text fixed style={s.draft}>DRAFT</Text>}
        <Text style={s.brand}>EXM GLOBAL | Afropay</Text>
        <Text style={s.sub}>Daily Rollout Report for DHL IROs</Text>
        <View style={s.facts}>
          {rows.map(([l, v]) => (
            <View key={l} style={s.row}><Text style={s.label}>{l}</Text><Text style={s.value}>{v}</Text></View>
          ))}
        </View>
        {shownSections(c.sections).map(([key, title, text]) => (
          <View key={key}>
            <Text style={s.heading} minPresenceAhead={30}>{title}</Text>
            <Text>{text}</Text>
          </View>
        ))}
        <Text fixed style={s.footer} render={({ pageNumber, totalPages }) => `${c.iroName}, ${longDate(c.date)}    |    Page ${pageNumber} of ${totalPages}`} />
      </Page>
    </Document>
  );
}

export function renderReportPdf(c: ReportContent, opts: { draft: boolean }): Promise<Buffer> {
  return renderToBuffer(<ReportPdf c={c} draft={opts.draft} />);
}
