// TAC provider invoice (SPEC.md §9).
//
// Laid out in the TAC's own required section order, because that is the order
// their processing team reads: TAC details · your business details · client
// details · provider details · service lines · purchase order · bank details.
//
// The critical difference from InvoicePDF: the invoice is ADDRESSED TO THE TAC,
// while the client (the injured person) appears as a separate identifying
// block. The client is never the payer and the document must never read as a
// payment request to them.
//
// Each service line carries the TAC/MBS item number, date of service, duration
// or quantity, fee, GST and total as separate columns — the GST column always
// prints, showing $0.00 on the usual GST-free services, because the TAC
// requires the field to be present rather than omitted.
import { Document, Page, Text, View, StyleSheet, Image } from '@react-pdf/renderer'
import path from 'path'
import { registerPdfFonts, SERIF } from './fonts'
import { stripDocYear } from '../format'
import { resolveServiceAddress, type ServiceAddress } from '../address'
import { lineItemParts } from '@/lib/line-item'

registerPdfFonts()

const LOGO_PATH = path.join(process.cwd(), 'public', 'salt-air-logo-pdf.png')

const NAVY = '#2C3E50'
const SAGE = '#76A58F'

/** The TAC's remittance address — a constant, never a contact row (SPEC §9). */
export const TAC_ADDRESS_LINES = ['TAC', 'GPO Box 2751', 'Melbourne VIC 3001'] as const

export interface TacPdfLine {
  item?: string | null
  description: string
  quantity?: number
  unit_price?: number
  subtotal?: number
  tax_rate?: number
  tac_code?: string
  duration_hours?: number
  qty?: number
  service_date?: string
}

export interface TacLineAmounts {
  code: string
  date: string
  /** Short title, printed bold (SPEC §10 B). */
  item: string
  /** Detail line beneath the title, or null. */
  detail: string | null
  /** Duration in hours, or quantity — whichever the item is measured in. */
  measure: string
  fee: number
  gst: number
  total: number
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * Resolves one raw line item into the seven columns the TAC asks for.
 * Pure and exported so it can be unit-tested without rendering a PDF.
 */
export function computeTacLine(li: TacPdfLine): TacLineAmounts {
  const qty = Number(li.quantity ?? 0)
  const unit = Number(li.unit_price ?? 0)
  const fee = round2(li.subtotal != null ? Number(li.subtotal) : qty * unit)
  const gst = round2(fee * (Number(li.tax_rate ?? 0) / 100))

  const hours = li.duration_hours
  const quantity = li.qty
  const measure =
    hours != null && Number(hours) > 0
      ? `${Number(hours)} hr${Number(hours) === 1 ? '' : 's'}`
      : quantity != null && Number(quantity) > 0
        ? String(Number(quantity))
        : '—'

  return {
    code: li.tac_code?.trim() || '—',
    date: formatDate(li.service_date),
    ...lineItemParts(li),
    measure,
    fee,
    gst,
    total: round2(fee + gst),
  }
}

/** Sums the resolved lines. Totals are derived from the same rows the PDF prints. */
export function sumTacLines(lines: TacLineAmounts[]) {
  const fee = round2(lines.reduce((a, l) => a + l.fee, 0))
  const gst = round2(lines.reduce((a, l) => a + l.gst, 0))
  return { fee, gst, total: round2(fee + gst) }
}

function formatCurrency(n: number) {
  return '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function formatDate(s: string | null | undefined) {
  if (!s) return '—'
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return '—'
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`
}

const styles = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 9.5, color: '#1e293b', padding: 42, backgroundColor: '#ffffff' },
  brandRule: { position: 'absolute', top: 0, left: 0, right: 0, height: 6, backgroundColor: NAVY },
  header: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 18 },
  logo: { width: 150, height: 'auto' },
  metaBlock: { alignItems: 'flex-end' },
  docLabel: { fontSize: 8, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 2, textAlign: 'right' },
  docTitle: { fontFamily: SERIF, fontWeight: 'semibold', fontSize: 22, color: NAVY, textAlign: 'right', marginTop: 2 },
  docMeta: { fontSize: 8.5, color: '#64748b', textAlign: 'right', marginTop: 6, lineHeight: 1.6 },
  divider: { borderBottom: '1pt solid #e2e8f0', marginBottom: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  col: { width: '48%' },
  sectionLabel: {
    fontSize: 7.5, fontFamily: 'Helvetica-Bold', color: NAVY,
    textTransform: 'uppercase', letterSpacing: 1, marginBottom: 3,
  },
  body: { fontSize: 9.5, color: '#1e293b', lineHeight: 1.6 },
  billTo: {
    padding: 10, backgroundColor: '#eef4f0', borderRadius: 4,
    borderLeft: `3pt solid ${SAGE}`, marginBottom: 16,
  },
  clientBlock: {
    padding: 10, borderWidth: 1, borderStyle: 'solid', borderColor: '#e2e8f0',
    borderRadius: 4, marginBottom: 16,
  },
  clientGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  clientCell: { width: '50%', marginBottom: 3 },
  clientKey: { fontSize: 7.5, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.5 },
  clientVal: { fontSize: 9.5, color: '#1e293b' },
  tableHeader: {
    flexDirection: 'row', backgroundColor: '#eef4f0', borderRadius: 4, padding: '6 8', marginBottom: 2,
  },
  tableHeaderText: {
    fontSize: 7.5, fontFamily: 'Helvetica-Bold', color: '#3f6b57',
    textTransform: 'uppercase', letterSpacing: 0.5,
  },
  tableRow: { flexDirection: 'row', padding: '6 8', borderBottom: '1pt solid #f1f5f9' },
  cell: { fontSize: 9, color: '#334155' },
  colCode: { flex: 1.3 },
  colDate: { flex: 1.5 },
  colDesc: { flex: 4 },
  // SPEC §10 B: item bold on its own line, detail beneath in the muted size.
  cellItem: { fontSize: 9, color: NAVY, fontWeight: 'bold' },
  cellDetail: { fontSize: 8, color: '#64748b', marginTop: 1.5, lineHeight: 1.3 },
  colMeasure: { flex: 1.2, textAlign: 'right' },
  colMoney: { flex: 1.4, textAlign: 'right' },
  totalsSection: { alignItems: 'flex-end', marginTop: 14 },
  totalsRow: { flexDirection: 'row', justifyContent: 'space-between', width: 220, marginBottom: 4 },
  totalsLabel: { fontSize: 9, color: '#64748b' },
  totalsValue: { fontSize: 9, color: '#334155' },
  totalDivider: { borderBottom: '1pt solid #e2e8f0', width: 220, marginBottom: 8, marginTop: 4 },
  grandTotalRow: { flexDirection: 'row', justifyContent: 'space-between', width: 220 },
  grandTotalLabel: { fontSize: 14, fontFamily: SERIF, fontWeight: 'semibold', color: NAVY },
  grandTotalValue: { fontSize: 14, fontFamily: SERIF, fontWeight: 'semibold', color: SAGE },
  bank: {
    marginTop: 20, padding: 12, backgroundColor: '#fffbeb',
    borderRadius: 4, borderLeft: '3pt solid #f59e0b',
  },
  bankLabel: {
    fontSize: 7.5, fontFamily: 'Helvetica-Bold', color: '#92400e',
    textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4,
  },
  bankText: { fontSize: 9, color: '#78350f', lineHeight: 1.6 },
  footer: {
    position: 'absolute', bottom: 28, left: 42, right: 42,
    borderTop: '1pt solid #e2e8f0', paddingTop: 8,
  },
  footerText: { fontSize: 7.5, color: '#94a3b8', textAlign: 'center', lineHeight: 1.5 },
})

interface Props {
  invoice: {
    invoice_number: string | null
    line_items: TacPdfLine[]
    created_at: string
    due_date: string | null
    tac_purchase_order?: string | null
    notes_client?: string | null
    /** Where the work was done, if that differs from the billing address. */
    service_address?: ServiceAddress | null
  }
  org: {
    name: string
    phone: string | null
    email: string | null
    address: string | null
    abn: string | null
    provider_name?: string | null
    provider_type?: string | null
    provider_medicare_stem?: string | null
    bank_account_name?: string | null
    bank_bsb?: string | null
    bank_account_number?: string | null
    bank_name?: string | null
  }
  /**
   * The client's details as they should appear. Pass the invoice's tac_snapshot
   * once it has one, so a sent invoice never changes when the contact is edited.
   */
  client: {
    name: string
    address: string | null
    claim_number: string | null
    date_of_birth: string | null
    date_of_accident: string | null
  }
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.clientCell}>
      <Text style={styles.clientKey}>{label}</Text>
      <Text style={styles.clientVal}>{value || '—'}</Text>
    </View>
  )
}

export function TacInvoicePDF({ invoice, org, client }: Props) {
  const lines = (invoice.line_items ?? []).map(computeTacLine)
  const totals = sumTacLines(lines)
  const providerName = org.provider_name?.trim() || org.name
  // TAC asks for the service location only when it differs from the billing
  // address, so this prints nothing on the usual same-address invoice.
  const serviceLoc = resolveServiceAddress(invoice.service_address, null)

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.brandRule} fixed />

        <View style={styles.header}>
          <Image src={LOGO_PATH} style={styles.logo} />
          <View style={styles.metaBlock}>
            <Text style={styles.docLabel}>Invoice</Text>
            <Text style={styles.docTitle}>{stripDocYear(invoice.invoice_number) ?? 'Draft'}</Text>
            <Text style={styles.docMeta}>
              {`Issued ${formatDate(invoice.created_at)}`}
              {invoice.due_date ? `\nDue ${formatDate(invoice.due_date)}` : ''}
              {invoice.tac_purchase_order ? `\nPurchase order ${invoice.tac_purchase_order}` : ''}
            </Text>
          </View>
        </View>

        <View style={styles.divider} />

        {/* 1. TAC details — the invoice is addressed to the TAC, not the client. */}
        <View style={styles.billTo}>
          <Text style={styles.sectionLabel}>Invoice to</Text>
          <Text style={styles.body}>{TAC_ADDRESS_LINES.join('\n')}</Text>
        </View>

        {/* 2 + 4. Your business details, and provider details. */}
        <View style={styles.row}>
          <View style={styles.col}>
            <Text style={styles.sectionLabel}>Business details</Text>
            <Text style={styles.body}>
              {org.name}
              {org.abn ? `\nABN ${org.abn}` : ''}
              {org.address ? `\n${org.address}` : ''}
              {org.email ? `\n${org.email}` : ''}
              {org.phone ? `\n${org.phone}` : ''}
            </Text>
            {serviceLoc && (
              <View style={{ marginTop: 6 }}>
                <Text style={styles.sectionLabel}>Service location</Text>
                <Text style={styles.body}>{serviceLoc.lines.join('\n')}</Text>
              </View>
            )}
          </View>
          <View style={styles.col}>
            <Text style={styles.sectionLabel}>Provider details</Text>
            <Text style={styles.body}>
              {providerName}
              {org.provider_type ? `\n${org.provider_type}` : ''}
              {org.provider_medicare_stem ? `\nMedicare stem ${org.provider_medicare_stem}` : ''}
            </Text>
          </View>
        </View>

        {/* 3. Client details — the injured person, identified but never billed. */}
        <View style={styles.clientBlock}>
          <Text style={styles.sectionLabel}>Client details</Text>
          <View style={styles.clientGrid}>
            <Field label="Name" value={client.name} />
            <Field label="TAC claim number" value={client.claim_number ?? ''} />
            <Field label="Date of birth" value={formatDate(client.date_of_birth)} />
            <Field label="Date of accident" value={formatDate(client.date_of_accident)} />
          </View>
          <View style={{ marginTop: 3 }}>
            <Text style={styles.clientKey}>Address</Text>
            <Text style={styles.clientVal}>{client.address || '—'}</Text>
          </View>
        </View>

        {/* 5. Service details. */}
        <Text style={styles.sectionLabel}>Service details</Text>
        <View style={styles.tableHeader}>
          <Text style={[styles.tableHeaderText, styles.colCode]}>Item no.</Text>
          <Text style={[styles.tableHeaderText, styles.colDate]}>Date</Text>
          <Text style={[styles.tableHeaderText, styles.colDesc]}>Item</Text>
          <Text style={[styles.tableHeaderText, styles.colMeasure]}>Hrs / Qty</Text>
          <Text style={[styles.tableHeaderText, styles.colMoney]}>Fee</Text>
          <Text style={[styles.tableHeaderText, styles.colMoney]}>GST</Text>
          <Text style={[styles.tableHeaderText, styles.colMoney]}>Total</Text>
        </View>
        {lines.map((l, i) => (
          <View key={i} style={styles.tableRow} wrap={false}>
            <Text style={[styles.cell, styles.colCode]}>{l.code}</Text>
            <Text style={[styles.cell, styles.colDate]}>{l.date}</Text>
            <View style={styles.colDesc}>
              <Text style={styles.cellItem}>{l.item}</Text>
              {l.detail && <Text style={styles.cellDetail}>{l.detail}</Text>}
            </View>
            <Text style={[styles.cell, styles.colMeasure]}>{l.measure}</Text>
            <Text style={[styles.cell, styles.colMoney]}>{formatCurrency(l.fee)}</Text>
            <Text style={[styles.cell, styles.colMoney]}>{formatCurrency(l.gst)}</Text>
            <Text style={[styles.cell, styles.colMoney]}>{formatCurrency(l.total)}</Text>
          </View>
        ))}

        <View style={styles.totalsSection}>
          <View style={styles.totalsRow}>
            <Text style={styles.totalsLabel}>Fees</Text>
            <Text style={styles.totalsValue}>{formatCurrency(totals.fee)}</Text>
          </View>
          {/* Always printed, even at $0.00 — the TAC requires the GST field. */}
          <View style={styles.totalsRow}>
            <Text style={styles.totalsLabel}>GST</Text>
            <Text style={styles.totalsValue}>{formatCurrency(totals.gst)}</Text>
          </View>
          <View style={styles.totalDivider} />
          <View style={styles.grandTotalRow}>
            <Text style={styles.grandTotalLabel}>Total</Text>
            <Text style={styles.grandTotalValue}>{formatCurrency(totals.total)}</Text>
          </View>
        </View>

        {/* 7. Bank details — the TAC pays by EFT. */}
        <View style={styles.bank}>
          <Text style={styles.bankLabel}>Payment by EFT</Text>
          <Text style={styles.bankText}>
            {`Account name: ${org.bank_account_name ?? '—'}`}
            {`\nBank: ${org.bank_name ?? '—'}`}
            {`\nBSB: ${org.bank_bsb ?? '—'}`}
            {`\nAccount number: ${org.bank_account_number ?? '—'}`}
          </Text>
        </View>

        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>
            {`${org.name}${org.abn ? ` · ABN ${org.abn}` : ''}${org.email ? ` · ${org.email}` : ''}`}
          </Text>
        </View>
      </Page>
    </Document>
  )
}
