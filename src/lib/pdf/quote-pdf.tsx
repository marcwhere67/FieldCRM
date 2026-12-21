import { Document, Page, Text, View, StyleSheet, Image } from '@react-pdf/renderer'
import path from 'path'
import { registerPdfFonts, SERIF } from './fonts'
import { getScope, QUOTE_TERMS, ADD_ONS } from '../scope-of-work'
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
    marginBottom: 18,
  },
  section: {
    marginBottom: 18,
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
  colTotal: { flex: 1.5, textAlign: 'right' },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: '10 10',
    borderBottom: '1pt solid #e2e8f0',
  },
  itemDescWrap: {
    flex: 1,
    paddingRight: 16,
  },
  itemTitle: {
    fontSize: 10.5,
    fontFamily: 'Helvetica-Bold',
    color: '#1e293b',
    lineHeight: 1.4,
  },
  itemScope: {
    fontSize: 9,
    color: '#64748b',
    fontStyle: 'italic',
    lineHeight: 1.45,
    marginTop: 2,
  },
  itemPrice: {
    fontSize: 10.5,
    fontFamily: 'Helvetica-Bold',
    color: NAVY,
    flexShrink: 0,
  },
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
  depositRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: 220,
    marginTop: 8,
    backgroundColor: '#fefce8',
    padding: '6 8',
    borderRadius: 4,
  },
  depositLabel: {
    fontSize: 9,
    color: '#854d0e',
    fontFamily: 'Helvetica-Bold',
  },
  depositValue: {
    fontSize: 9,
    color: '#854d0e',
    fontFamily: 'Helvetica-Bold',
  },
  notes: {
    marginTop: 14,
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
  statusBadge: {
    padding: '4 10',
    borderRadius: 20,
    alignSelf: 'flex-end',
    marginTop: 4,
  },
  statusText: {
    fontSize: 8,
    fontFamily: 'Helvetica-Bold',
    textTransform: 'uppercase',
    letterSpacing: 1,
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
  scopeSection: {
    marginTop: 26,
  },
  scopeHeading: {
    fontFamily: SERIF,
    fontWeight: 'semibold',
    fontSize: 16,
    color: NAVY,
    marginBottom: 10,
  },
  scopeTitle: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 10,
    color: NAVY,
    marginBottom: 3,
  },
  scopeIntro: {
    fontSize: 9,
    color: '#475569',
    lineHeight: 1.5,
    marginBottom: 8,
  },
  scopeSubLabel: {
    fontSize: 9,
    fontFamily: 'Helvetica-Bold',
    color: '#334155',
    marginTop: 8,
    marginBottom: 4,
  },
  bullet: {
    flexDirection: 'row',
    marginBottom: 3,
  },
  bulletDot: {
    fontSize: 9,
    color: SAGE,
    width: 12,
  },
  bulletText: {
    fontSize: 9,
    color: '#334155',
    lineHeight: 1.4,
    flex: 1,
  },
  termsSection: {
    marginBottom: 12,
  },
  termsHeading: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 10,
    color: NAVY,
    marginBottom: 4,
  },
  termsParagraph: {
    fontSize: 9,
    color: '#475569',
    lineHeight: 1.5,
    marginBottom: 4,
  },
  termsBullets: {
    marginTop: 2,
    marginBottom: 4,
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
  item?: string | null
  description: string
  quantity: number
  unit_price: number
  subtotal: number
}

interface Props {
  quote: {
    quote_number: string
    status: string
    line_items: LineItem[]
    subtotal: number
    tax: number
    total: number
    notes_client: string | null
    valid_until: string | null
    deposit_amount: number | null
    created_at: string
    clean_type?: string | null
    clean_frequency?: string | null
    service_address?: ServiceAddress | null
    approved_by?: string | null
    approved_at?: string | null
  }
  org: {
    name: string
    phone: string | null
    email: string | null
    address: string | null
    abn: string | null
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

const FREQ_LABELS: Record<string, string> = { oneoff: 'One-off', weekly: 'Weekly', fortnightly: 'Fortnightly', monthly: 'Monthly' }

export function QuotePDF({ quote, org, contact }: Props) {
  const scope = getScope(quote.clean_type)
  const serviceAddr = resolveServiceAddress(quote.service_address, contact)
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

        {/* Parties — prepared-for left, quote meta right (symmetrical) */}
        <View style={styles.partiesRow}>
          <View>
            <Text style={styles.sectionLabel}>Prepared for</Text>
            <Text style={styles.billTo}>
              {[
                `${contact.first_name} ${contact.last_name}`.trim(),
                serviceAddr?.label || '',
                ...(serviceAddr?.lines ?? []),
                contact.email || '',
              ].filter(Boolean).join('\n')}
            </Text>
          </View>
          <View style={styles.metaBlock}>
            <Text style={styles.docLabel}>Quote</Text>
            <Text style={styles.docTitle}>{stripDocYear(quote.quote_number)}</Text>
            <Text style={styles.docMeta}>
              Quote date: {formatDate(quote.created_at)}{'\n'}
              {quote.valid_until ? `Expiry date: ${formatDate(quote.valid_until)}\n` : ''}
              {quote.clean_frequency && quote.clean_frequency !== 'oneoff' ? `Frequency: ${FREQ_LABELS[quote.clean_frequency] ?? quote.clean_frequency}` : ''}
            </Text>
          </View>
        </View>

        {/* Line items */}
        <View style={styles.section}>
          <View style={styles.tableHeader}>
            <Text style={[styles.tableHeaderText, styles.colDesc]}>Description</Text>
            <Text style={[styles.tableHeaderText, styles.colTotal]}>Price</Text>
          </View>
          {quote.line_items.map((line, i) => {
            // The quote PDF has always printed a bold title with the scope
            // beneath; since SPEC §10 B the invoice does too, from this same
            // helper, so the two documents cannot drift apart.
            const { item, detail } = lineItemParts(line)
            return (
              <View key={i} style={styles.itemRow}>
                <View style={styles.itemDescWrap}>
                  <Text style={styles.itemTitle}>{item}</Text>
                  {detail && <Text style={styles.itemScope}>{detail}</Text>}
                </View>
                <Text style={styles.itemPrice}>{formatCurrency(line.subtotal)}</Text>
              </View>
            )
          })}
        </View>

        {/* Totals */}
        <View style={styles.totalsSection}>
          {quote.tax > 0 && (
            <>
              <View style={styles.totalsRow}>
                <Text style={styles.totalsLabel}>Subtotal</Text>
                <Text style={styles.totalsValue}>{formatCurrency(quote.subtotal)}</Text>
              </View>
              <View style={styles.totalsRow}>
                <Text style={styles.totalsLabel}>GST (10%)</Text>
                <Text style={styles.totalsValue}>{formatCurrency(quote.tax)}</Text>
              </View>
            </>
          )}
          <View style={styles.totalDivider} />
          <View style={styles.grandTotalRow}>
            <Text style={styles.grandTotalLabel}>Total</Text>
            <Text style={styles.grandTotalValue}>{formatCurrency(quote.total)}</Text>
          </View>
          {quote.deposit_amount && quote.deposit_amount > 0 && (
            <View style={styles.depositRow}>
              <Text style={styles.depositLabel}>Deposit required to book</Text>
              <Text style={styles.depositValue}>{formatCurrency(quote.deposit_amount)}</Text>
            </View>
          )}
        </View>

        {/* Acceptance stamp (once accepted) — otherwise how-to-accept */}
        {quote.status === 'approved' && quote.approved_by ? (
          <View style={[styles.notes, { backgroundColor: '#eef4f0', borderColor: '#cfe0d6' }]}>
            <Text style={styles.notesLabel}>Accepted</Text>
            <Text style={styles.notesText}>
              Accepted by {quote.approved_by}{quote.approved_at ? ` on ${formatDate(quote.approved_at)}` : ''}.
            </Text>
          </View>
        ) : (
          <View style={styles.notes}>
            <Text style={styles.notesLabel}>How to accept this quote</Text>
            <Text style={styles.notesText}>
              Use the approval link in your email{org.phone ? `, or call us on ${org.phone}` : ''}
              {org.email ? `, or reply to ${org.email}` : ''}.
              {quote.valid_until ? ` This quote is valid until ${formatDate(quote.valid_until)}.` : ''}
            </Text>
          </View>
        )}

        {/* Notes */}
        {quote.notes_client && (
          <View style={styles.notes}>
            <Text style={styles.notesLabel}>Notes</Text>
            <Text style={styles.notesText}>{quote.notes_client}</Text>
          </View>
        )}

        {/* Scope of Work — driven by the quote's clean type */}
        {scope && (
          <View style={styles.scopeSection} break>
            <Text style={styles.scopeHeading}>Scope of Work</Text>
            <Text style={styles.scopeTitle}>{scope.title}</Text>
            <Text style={styles.scopeIntro}>{scope.intro}</Text>

            <Text style={styles.scopeSubLabel}>Includes:</Text>
            {scope.includes.map((b, i) => (
              <View key={`inc-${i}`} style={styles.bullet} wrap={false}>
                <Text style={styles.bulletDot}>•</Text>
                <Text style={styles.bulletText}>{b}</Text>
              </View>
            ))}

            {scope.footnote && (
              <Text style={[styles.notesText, { marginTop: 8, fontStyle: 'italic' }]}>{scope.footnote}</Text>
            )}

            {/* Add-ons — informational only, same list under every clean type */}
            <Text style={styles.scopeSubLabel}>Optional Add-ons (available on request):</Text>
            {ADD_ONS.map((b, i) => (
              <View key={`addon-${i}`} style={styles.bullet} wrap={false}>
                <Text style={styles.bulletDot}>•</Text>
                <Text style={styles.bulletText}>{b}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Terms & Conditions — always shown, on its own page */}
        <View style={styles.scopeSection} break>
          <Text style={styles.scopeHeading}>Terms &amp; Conditions</Text>
          {QUOTE_TERMS.map((section, si) => (
            <View key={`term-${si}`} style={styles.termsSection} wrap={false}>
              <Text style={styles.termsHeading}>{section.heading}</Text>
              {section.blocks.map((block, bi) =>
                'bullets' in block ? (
                  <View key={`b-${si}-${bi}`} style={styles.termsBullets}>
                    {block.bullets.map((b, i) => (
                      <View key={`tb-${si}-${bi}-${i}`} style={styles.bullet}>
                        <Text style={styles.bulletDot}>•</Text>
                        <Text style={styles.bulletText}>{b}</Text>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text key={`p-${si}-${bi}`} style={styles.termsParagraph}>
                    {block.text}
                  </Text>
                )
              )}
            </View>
          ))}
        </View>

      </Page>
    </Document>
  )
}
