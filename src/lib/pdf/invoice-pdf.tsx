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

const styles = StyleSheet.create({
  page: {
    fontFamily: 'Helvetica',
    fontSize: 10,
    color: '#1e293b',
    padding: 48,
    backgroundColor: '#ffffff',
  },
  brandRule: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 6,
    backgroundColor: NAVY,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  logo: {
    width: 170,
    height: 'auto',
  },
  orgBlock: {
    alignItems: 'flex-end',
  },
  orgName: {
    fontFamily: SERIF,
    fontWeight: 'normal',
    fontSize: 20,
    color: NAVY,
    marginBottom: 4,
    textAlign: 'right',
  },
  orgContact: {
    fontSize: 9,
    color: '#64748b',
    lineHeight: 1.6,
    textAlign: 'right',
  },
  partiesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  metaBlock: {
    alignItems: 'flex-end',
  },
  docLabel: {
    fontSize: 9,
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: 2,
    textAlign: 'right',
  },
  docTitle: {
    fontFamily: SERIF,
    fontWeight: 'semibold',
    fontSize: 26,
    color: NAVY,
    textAlign: 'right',
    marginTop: 2,
  },
  docMeta: {
    fontSize: 9,
    color: '#64748b',
    textAlign: 'right',
    marginTop: 8,
    lineHeight: 1.6,
  },
  divider: {
    borderBottom: '1pt solid #e2e8f0',
    marginBottom: 24,
  },
  section: {
    marginBottom: 24,
  },
  sectionLabel: {
    fontSize: 8,
    fontFamily: 'Helvetica-Bold',
    color: NAVY,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  billTo: {
    fontSize: 10,
    color: '#1e293b',
    lineHeight: 1.6,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#eef4f0',
    borderRadius: 4,
    padding: '8 10',
    marginBottom: 2,
  },
  tableHeaderText: {
    fontSize: 8,
    fontFamily: 'Helvetica-Bold',
    color: '#3f6b57',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tableRow: {
    flexDirection: 'row',
    padding: '8 10',
    borderBottom: '1pt solid #f1f5f9',
  },
  tableCell: {
    fontSize: 10,
    color: '#334155',
  },
  colDesc: { flex: 4 },
  // SPEC §10 B: the item reads as the title of the row, the detail as a
  // secondary line beneath it, so a long description no longer competes with
  // the thing actually sold.
  cellItem: { fontSize: 10, color: '#1e293b', fontWeight: 'bold' },
  cellDetail: { fontSize: 9, color: '#64748b', marginTop: 2, lineHeight: 1.35 },
  colTotal: { flex: 1.5, textAlign: 'right' },
  totalsSection: {
    alignItems: 'flex-end',
    marginTop: 16,
  },
  totalsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: 220,
    marginBottom: 4,
  },
  totalsLabel: {
    fontSize: 9,
    color: '#64748b',
  },
  totalsValue: {
    fontSize: 9,
    color: '#334155',
  },
  totalDivider: {
    borderBottom: '1pt solid #e2e8f0',
    width: 220,
    marginBottom: 8,
    marginTop: 4,
  },
  grandTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: 220,
  },
  grandTotalLabel: {
    fontSize: 15,
    fontFamily: SERIF,
    fontWeight: 'semibold',
    color: NAVY,
  },
  grandTotalValue: {
    fontSize: 15,
    fontFamily: SERIF,
    fontWeight: 'semibold',
    color: SAGE,
  },
  paidBanner: {
    marginTop: 32,
    padding: '10 14',
    backgroundColor: '#f0fdf4',
    borderRadius: 4,
    borderLeft: '3pt solid #22c55e',
  },
  paidText: {
    fontSize: 10,
    fontFamily: 'Helvetica-Bold',
    color: '#15803d',
  },
  notes: {
    marginTop: 24,
    padding: 12,
    backgroundColor: '#eef4f0',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: '#cfe0d6',
    borderRadius: 4,
  },
  notesLabel: {
    fontSize: 8,
    fontFamily: 'Helvetica-Bold',
    color: '#3f6b57',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 6,
  },
  notesText: {
    fontSize: 9,
    color: '#3f6b57',
    lineHeight: 1.6,
  },
  paymentSection: {
    marginTop: 24,
    padding: 12,
    backgroundColor: '#fffbeb',
    borderRadius: 4,
    borderLeft: '3pt solid #f59e0b',
  },
  paymentLabel: {
    fontSize: 8,
    fontFamily: 'Helvetica-Bold',
    color: '#92400e',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  paymentText: {
    fontSize: 9,
    color: '#78350f',
    lineHeight: 1.6,
  },
  termsSection: {
    marginTop: 24,
    paddingTop: 12,
    borderTop: '1pt solid #e2e8f0',
  },
  termsLabel: {
    fontSize: 8,
    fontFamily: 'Helvetica-Bold',
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  termsText: {
    fontSize: 8.5,
    color: '#64748b',
    lineHeight: 1.6,
  },
  footer: {
    position: 'absolute',
    bottom: 32,
    left: 48,
    right: 48,
    borderTop: '1pt solid #e2e8f0',
    paddingTop: 10,
  },
  footerText: {
    fontSize: 8,
    color: '#94a3b8',
    textAlign: 'center',
    lineHeight: 1.5,
  },
})

function formatCurrency(n: number) {
  return '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function formatDate(s: string | null | undefined) {
  if (!s) return '—'
  const d = new Date(s)
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`
}

interface LineItem {
  /** Short title, printed bold (SPEC §10 B). */
  item?: string | null
  description: string
  quantity: number
  unit_price: number
  subtotal: number
}

interface Props {
  invoice: {
    invoice_number: string | null
    status: string
    line_items: LineItem[]
    subtotal: number
    tax: number
    total: number
    notes_client?: string | null
    deposit_credit?: number | null
    service_address?: ServiceAddress | null
    service_date?: string | null
    due_date: string | null
    created_at: string
    stripe_payment_link?: string | null
  }
  org: {
    name: string
    phone: string | null
    email: string | null
    address: string | null
    abn: string | null
    bank_account_name?: string | null
    bank_bsb?: string | null
    bank_account_number?: string | null
    bank_payid?: string | null
    payment_instructions?: string | null
  }
  contact: {
    first_name: string
    last_name: string
    email: string
    address_line1: string | null
    address_line2?: string | null
    suburb: string | null
    state: string | null
    postcode: string | null
  }
}

export function InvoicePDF({ invoice, org, contact }: Props) {
  const isPaid = invoice.status === 'paid'
  const isOverdue = invoice.status === 'overdue'
  const depositCredit = Number(invoice.deposit_credit ?? 0)
  const amountDue = invoice.total - depositCredit
  const billAddr = resolveServiceAddress(invoice.service_address, contact)

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.brandRule} fixed />
        {/* Header — logo left, business details top-right */}
        <View style={styles.header}>
          <Image src={LOGO_PATH} style={styles.logo} />
          <View style={styles.orgBlock}>
            <Text style={styles.orgName}>{org.name}</Text>
            <Text style={styles.orgContact}>
              {org.abn ? `ABN ${org.abn}\n` : ''}{org.email ?? ''}{org.phone ? `\n${org.phone}` : ''}
            </Text>
          </View>
        </View>

        <View style={styles.divider} />

        {/* Parties — bill-to left, invoice meta right (symmetrical) */}
        <View style={styles.partiesRow}>
          <View>
            <Text style={styles.sectionLabel}>Bill to</Text>
            <Text style={styles.billTo}>
              {[
                `${contact.first_name} ${contact.last_name}`.trim(),
                billAddr?.label || '',
                ...(billAddr?.lines ?? []),
                contact.email || '',
              ].filter(Boolean).join('\n')}
            </Text>
          </View>
          <View style={styles.metaBlock}>
            {/* "Tax Invoice" is only valid (and required) when GST is charged; plain "Invoice" otherwise */}
            <Text style={styles.docLabel}>{invoice.tax > 0 ? 'Tax Invoice' : 'Invoice'}</Text>
            <Text style={styles.docTitle}>{stripDocYear(invoice.invoice_number)}</Text>
            <Text style={styles.docMeta}>
              Issued: {formatDate(invoice.created_at)}{'\n'}
              {invoice.service_date ? `Service date: ${formatDate(invoice.service_date)}\n` : ''}
              {invoice.due_date ? `Due: ${formatDate(invoice.due_date)}` : ''}
            </Text>
          </View>
        </View>

        {/* Line items */}
        <View style={styles.section}>
          <View style={styles.tableHeader}>
            <Text style={[styles.tableHeaderText, styles.colDesc]}>Item</Text>
            <Text style={[styles.tableHeaderText, styles.colTotal]}>Price</Text>
          </View>
          {invoice.line_items.map((line, i) => {
            const { item, detail } = lineItemParts(line)
            return (
              <View key={i} style={styles.tableRow}>
                <View style={styles.colDesc}>
                  <Text style={styles.cellItem}>{item}</Text>
                  {detail && <Text style={styles.cellDetail}>{detail}</Text>}
                </View>
                <Text style={[styles.tableCell, styles.colTotal]}>{formatCurrency(line.subtotal)}</Text>
              </View>
            )
          })}
        </View>

        {/* Totals */}
        <View style={styles.totalsSection}>
          {invoice.tax > 0 && (
            <>
              <View style={styles.totalsRow}>
                <Text style={styles.totalsLabel}>Subtotal</Text>
                <Text style={styles.totalsValue}>{formatCurrency(invoice.subtotal)}</Text>
              </View>
              <View style={styles.totalsRow}>
                <Text style={styles.totalsLabel}>GST (10%)</Text>
                <Text style={styles.totalsValue}>{formatCurrency(invoice.tax)}</Text>
              </View>
            </>
          )}
          <View style={styles.totalDivider} />
          <View style={styles.grandTotalRow}>
            <Text style={styles.grandTotalLabel}>Total</Text>
            <Text style={styles.grandTotalValue}>{formatCurrency(invoice.total)}</Text>
          </View>
          {depositCredit > 0 && (
            <>
              <View style={[styles.totalsRow, { marginTop: 8 }]}>
                <Text style={styles.totalsLabel}>Less deposit paid</Text>
                <Text style={styles.totalsValue}>-{formatCurrency(depositCredit)}</Text>
              </View>
              <View style={styles.totalDivider} />
              <View style={styles.grandTotalRow}>
                <Text style={styles.grandTotalLabel}>Amount due</Text>
                <Text style={styles.grandTotalValue}>{formatCurrency(amountDue)}</Text>
              </View>
            </>
          )}
        </View>

        {/* Status banners */}
        {isPaid && (
          <View style={styles.paidBanner}>
            <Text style={styles.paidText}>✓ Paid — Thank you for your payment.</Text>
          </View>
        )}

        {/* Bank transfer details (shown while unpaid) */}
        {!isPaid && (org.bank_bsb || org.bank_account_number || org.bank_payid) && (
          <View style={styles.paymentSection}>
            <Text style={styles.paymentLabel}>Payment — Bank Transfer</Text>
            <Text style={styles.paymentText}>
              {org.bank_account_name ? `${org.bank_account_name}\n` : ''}
              {org.bank_bsb ? `BSB: ${org.bank_bsb}    ` : ''}{org.bank_account_number ? `Acc: ${org.bank_account_number}` : ''}
              {org.bank_payid ? `\nPayID: ${org.bank_payid}` : ''}
              {`\nReference: ${stripDocYear(invoice.invoice_number)}`}
              {org.payment_instructions ? `\n${org.payment_instructions}` : ''}
            </Text>
          </View>
        )}


        {isOverdue && (
          <View style={styles.paymentSection}>
            <Text style={styles.paymentLabel}>Payment overdue</Text>
            <Text style={styles.paymentText}>
              Please contact us to arrange payment.{'\n'}
              {[org.phone, org.email].filter(Boolean).join('  ·  ')}
            </Text>
          </View>
        )}

        {/* Notes */}
        {invoice.notes_client && (
          <View style={styles.notes}>
            <Text style={styles.notesLabel}>Notes</Text>
            <Text style={styles.notesText}>{invoice.notes_client}</Text>
          </View>
        )}

        {/* Payment terms — shown on every invoice */}
        <View style={styles.termsSection}>
          <Text style={styles.termsLabel}>Payment Terms</Text>
          <Text style={styles.termsText}>
            Payment is due by the date shown above. Payments received more than 48 hours after the due date may incur: a $25 late fee, plus 5% of the total invoice per week overdue.
          </Text>
        </View>

      </Page>
    </Document>
  )
}
