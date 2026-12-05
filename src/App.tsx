import React, { useState, useEffect, useRef } from 'react';
import {
  Calendar,
  Download,
  Zap,
  Upload,
  Paperclip,
  User,
  Lock,
  LogOut,
} from 'lucide-react';
import jsPDF from 'jspdf';
import { supabase } from './supabaseClient';

type Receipt = {
  id: number;
  payment_id: number;
  issued_on: string;
  paid_on: string;
  month_label: string;
  rent_amount: number;
  utility_amount: number;
  amount_received: number;
  address: string;
  tenant_name: string;
  tenant_cf: string;
};

const dateIT = (date: string) => date.split('-').reverse().join('/');
const amountIT = (n: number) => new Intl.NumberFormat('it-IT', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(Number(n));

export default function App() {
  const [contract, setContract] = useState<any>(null);
  const [payments, setPayments] = useState<any[]>([]);
  const [receipts, setReceipts] = useState<Record<number, Receipt>>({});
  const [billsMap, setBillsMap] = useState<{ [paymentId: number]: any[] }>({});
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'owner' | 'tenant'>('tenant');

  const [session, setSession] = useState<any>(null);
  const [role, setRole] = useState<'owner' | 'tenant' | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [documents, setDocuments] = useState<any[]>([]);

  const [billBusy, setBillBusy] = useState(false);
  const billOperation = useRef(false);

  const [billForm, setBillForm] = useState({
    type: 'Luce',
    billAmount: '',
    tenantShare: '',
    selectedMonthId: '',
    fileName: null as string | null,
  });

  useEffect(() => {
    const applySession = async (s: any) => {
      setSession(s);
      if (!s) {
        setRole(null);
        setContract(null);
        setPayments([]);
        setReceipts({});
        setBillsMap({});
        setDocuments([]);
        setViewMode('tenant');
        setAuthReady(true);
        return;
      }
      const { data: r } = await supabase.rpc('my_role');
      const myRole = r === 'owner' || r === 'tenant' ? r : null;
      setRole(myRole);
      setViewMode(myRole === 'owner' ? 'owner' : 'tenant');
      if (myRole) await Promise.all([fetchData(), fetchDocuments()]);
      setAuthReady(true);
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      applySession(session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
          setTimeout(() => applySession(session), 0);
        }
      }
    );

    return () => listener.subscription.unsubscribe();
  }, []);

  // Apre un file del bucket privato con un link temporaneo (valido 60 secondi).
  // I percorsi che iniziano con "/" o "http" sono file statici di esempio.
  const openStoredFile = async (path: string) => {
    if (!path) return;
    if (path.startsWith('/') || path.startsWith('http')) {
      window.open(path, '_blank', 'noopener,noreferrer');
      return;
    }
    const w = window.open('', '_blank');
    const { data, error } = await supabase.storage
      .from('bollette')
      .createSignedUrl(path, 60);
    if (error || !data?.signedUrl) {
      w?.close();
      alert('Impossibile aprire il file: ' + (error?.message || 'non trovato'));
      return;
    }
    if (w) {
      w.opener = null;
      w.location.href = data.signedUrl;
    } else {
      window.location.href = data.signedUrl;
    }
  };

  const fetchDocuments = async () => {
    const { data } = await supabase
      .from('property_documents')
      .select('*')
      .order('id');
    if (data) setDocuments(data);
  };

  const fetchData = async () => {
    try {
      setLoading(true);
      setErrorMsg(null);

      const { data: tenantData, error: tErr } = await supabase
        .from('tenants')
        .select('*')
        .limit(1)
        .maybeSingle();
      if (tErr) throw tErr;
      if (tenantData) setContract(tenantData);

      const { data: paymentsData, error: pErr } = await supabase
        .from('payments')
        .select('*')
        .order('id');
      if (pErr) throw pErr;
      if (paymentsData) setPayments(paymentsData);

      const { data: frozenReceipts, error: receiptError } = await supabase
        .from('gestaffitto_receipts')
        .select('id,payment_id,issued_on,paid_on,month_label,rent_amount,utility_amount,amount_received,address,tenant_name,tenant_cf')
        .is('voided_at', null);
      if (receiptError) throw receiptError;
      setReceipts(Object.fromEntries((frozenReceipts || []).map((r: Receipt) => [r.payment_id, r])));

      const { data: billsData, error: bErr } = await supabase
        .from('bills')
        .select('*');
      if (bErr) throw bErr;
      
      if (billsData) {
        const map: { [paymentId: number]: any[] } = {};
        billsData.forEach((bill) => {
          if (!map[bill.payment_id]) {
            map[bill.payment_id] = [];
          }
          map[bill.payment_id].push(bill);
        });
        setBillsMap(map);
      }

    } catch (err: any) {
      console.error('Errore dettagliato:', err);
      setErrorMsg(err.message || JSON.stringify(err));
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) setBillForm({ ...billForm, fileName: file.name });
  };

  const handleApplyUtility = async (e: React.FormEvent) => {
    e.preventDefault();
    if (role !== 'owner' || billOperation.current) return;
    const share = Number(billForm.tenantShare);
    const total = billForm.billAmount.trim() === '' ? share : Number(billForm.billAmount);
    const monthId = Number(billForm.selectedMonthId);
    if (!Number.isSafeInteger(monthId) || monthId <= 0 ||
        !Number.isFinite(share) || !Number.isFinite(total) || share <= 0 || total < share) {
      alert('Seleziona un mese e inserisci una quota valida, non superiore al totale della bolletta.');
      return;
    }
    const input = document.getElementById('pdf-file-input') as HTMLInputElement | null;
    const file = input?.files?.[0];
    billOperation.current = true;
    setBillBusy(true);
    try {
      let storagePath = '';
      if (file) {
        storagePath = `bolletta_${monthId}_${crypto.randomUUID()}.pdf`;
        const { error: uploadError } = await supabase.storage.from('bollette').upload(storagePath, file);
        if (uploadError) {
          alert('Errore durante il caricamento del PDF: ' + uploadError.message);
          return;
        }
      }
      const { error } = await supabase.rpc('gestaffitto_add_bill_v1', {
        p_payment_id: monthId,
        p_utility_type: billForm.type,
        p_bill_total: total,
        p_tenant_share: share,
        p_file_url: storagePath,
      });
      if (error) {
        await fetchData();
        alert('Non ho potuto confermare il salvataggio: ' + error.message + ' Verifica il registro prima di riprovare.');
        return;
      }
      setBillForm({ type: 'Luce', billAmount: '', tenantShare: '', selectedMonthId: '', fileName: null });
      if (input) input.value = '';
      await fetchData();
    } catch {
      await fetchData();
      alert('Connessione interrotta. Verifica il registro prima di riprovare.');
    } finally {
      billOperation.current = false;
      setBillBusy(false);
    }
  };

  const handleRemoveBill = async (paymentId: number, status: string, bill: { id: number; utility_type: string; tenant_share: number }) => {
    if (role !== 'owner' || billOperation.current) return;
    const paidWarning = status === 'Pagato'
      ? ' Il mese risulta già pagato: cambia il totale del mese, non l’importo della ricevuta già registrata.'
      : '';
    if (!window.confirm(`Togli la bolletta ${bill.utility_type} (quota € ${Number(bill.tenant_share).toFixed(2)})? Il totale del mese verrà ricalcolato.${paidWarning}`)) return;
    billOperation.current = true;
    setBillBusy(true);
    try {
      const { error } = await supabase.rpc('gestaffitto_remove_bill_v1', { p_payment_id: paymentId, p_bill_id: bill.id });
      await fetchData();
      if (error) alert('Non ho potuto confermare la rimozione: ' + error.message);
    } catch {
      await fetchData();
      alert('Connessione interrotta. Verifica il registro prima di riprovare.');
    } finally {
      billOperation.current = false;
      setBillBusy(false);
    }
  };

  const togglePaymentStatus = async (payment: any) => {
    if (role !== 'owner' || billOperation.current) return;
    const markPaid = payment.status !== 'Pagato';
    const total = Number(payment.total);
    if (markPaid && (!Number.isFinite(total) || total <= 0)) {
      alert('Il totale deve essere maggiore di zero per registrare il saldo.');
      return;
    }
    const message = markPaid
      ? `Confermi di aver ricevuto € ${amountIT(total)} per ${payment.month}? Questo importo resterà fisso sulla ricevuta.`
      : receipts[payment.id]
        ? 'Vuoi riportare il mese in attesa di saldo? La ricevuta registrata non sarà più scaricabile. Se registri di nuovo il pagamento verrà creata una nuova ricevuta.'
        : 'Vuoi riportare questo mese in attesa di saldo?';
    if (!window.confirm(message)) return;
    billOperation.current = true;
    setBillBusy(true);
    try {
      const { error } = await supabase.rpc('gestaffitto_set_paid_v1', {
        p_payment_id: payment.id, p_paid: markPaid, p_expected_total: markPaid ? total : null,
      });
      if (error) alert('Stato non aggiornato: ' + error.message);
    } catch {
      alert('Connessione interrotta. Verifica lo stato prima di riprovare.');
    } finally {
      await fetchData();
      billOperation.current = false;
      setBillBusy(false);
    }
  };

  const generatePDF = (receipt: Receipt) => {
    const doc = new jsPDF();
    const number = `RICEV-GA-${receipt.id}/${receipt.issued_on.slice(0, 4)}`;
    doc.setFontSize(18);
    doc.text('RICEVUTA DI PAGAMENTO', 105, 20, { align: 'center' });
    doc.setFontSize(10);
    doc.text(`Ricevuta N°: ${number}`, 20, 33);
    doc.text(`Data emissione: ${dateIT(receipt.issued_on)}`, 125, 33);
    doc.text(`Data pagamento: ${dateIT(receipt.paid_on)}`, 20, 40);
    let y = 50;
    for (const value of [
      `Immobile: ${receipt.address}`,
      `Inquilino: ${receipt.tenant_name}${receipt.tenant_cf ? ' (' + receipt.tenant_cf + ')' : ''}`,
      `Riferimento mese: ${receipt.month_label}`,
    ]) {
      const lines = doc.splitTextToSize(value, 165);
      doc.text(lines, 20, y);
      y += lines.length * 5 + 3;
    }
    doc.line(20, y, 190, y);
    doc.text('Canone di locazione', 20, y + 10);
    doc.text(amountIT(receipt.rent_amount) + ' €', 187, y + 10, { align: 'right' });
    doc.text('Rimborso spese utenze / documenti', 20, y + 19);
    doc.text(amountIT(receipt.utility_amount) + ' €', 187, y + 19, { align: 'right' });
    doc.line(20, y + 25, 190, y + 25);
    doc.setFontSize(12);
    doc.text('TOTALE RICEVUTO:', 20, y + 35);
    doc.text(amountIT(receipt.amount_received) + ' €', 187, y + 35, { align: 'right' });
    doc.save(number.replace('/', '-') + '.pdf');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) {
      alert('Errore di accesso: credenziali non valide.');
      setPassword('');
    } else {
      setEmail('');
      setPassword('');
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  if (!authReady) {
    return (
      <div style={{ padding: '40px', textAlign: 'center' }}>
        Caricamento... ⏳
      </div>
    );
  }

  if (!session || !role) {
    return (
      <div style={{ fontFamily: 'sans-serif', backgroundColor: '#f4f6f8', minHeight: '100vh', display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '16px' }}>
        <div style={{ backgroundColor: 'white', padding: '24px', borderRadius: '8px', width: '100%', maxWidth: '340px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
            <Lock color="#2d3748" size={20} />
            <h3 style={{ margin: 0, fontSize: '18px' }}>Area riservata</h3>
          </div>
          <p style={{ margin: '0 0 16px 0', fontSize: '13px', color: '#718096' }}>
            {session && !role
              ? 'Questo account non ha accesso a questa area.'
              : 'Accedi con le credenziali ricevute dal proprietario.'}
          </p>
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <input type="email" aria-label="Email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required style={{ padding: '8px', borderRadius: '4px', border: '1px solid #cbd5e0', fontSize: '16px' }} />
            <input type="password" aria-label="Password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required style={{ padding: '8px', borderRadius: '4px', border: '1px solid #cbd5e0', fontSize: '16px' }} />
            <button type="submit" style={{ backgroundColor: '#3182ce', color: 'white', border: 'none', padding: '8px', borderRadius: '4px', fontWeight: 'bold', cursor: 'pointer' }}>Accedi</button>
            {session && !role && (
              <button type="button" onClick={handleLogout} style={{ backgroundColor: '#edf2f7', color: '#4a5568', border: 'none', padding: '8px', borderRadius: '4px', fontWeight: 'bold', cursor: 'pointer' }}>Esci</button>
            )}
          </form>
        </div>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div
        style={{
          padding: '40px',
          textAlign: 'center',
          backgroundColor: '#fff5f5',
          color: '#c53030',
          minHeight: '100vh',
        }}
      >
        <h2>Errore di connessione a Supabase:</h2>
        <p style={{ fontWeight: 'bold' }}>{errorMsg}</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div style={{ padding: '40px', textAlign: 'center' }}>
        Caricamento dati dal database in corso... ⏳
      </div>
    );
  }

  return (
    <div
      style={{
        fontFamily: 'sans-serif',
        backgroundColor: '#f4f6f8',
        minHeight: '100vh',
        padding: '16px',
      }}
    >
      <div style={{ maxWidth: '1000px', margin: '0 auto' }}>
        <header
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            marginBottom: '20px',
            backgroundColor: 'white',
            padding: '16px',
            borderRadius: '8px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
          }}
        >
          <div>
            <h1 style={{ fontSize: '20px', margin: 0, color: '#1a202c' }}>
              {viewMode === 'owner'
                ? 'Gestione Affitto Transitorio (Proprietario)'
                : 'Area Personale Inquilino'}
            </h1>
            <p
              style={{
                color: '#718096',
                margin: '4px 0 0 0',
                fontSize: '13px',
              }}
            >
              {contract?.address} — {contract?.tenant_name}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <>
{role === 'owner' && (
                <button
                  onClick={() => setViewMode(viewMode === 'owner' ? 'tenant' : 'owner')}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', backgroundColor: '#319795', color: 'white', border: 'none', padding: '8px 14px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '13px', width: '100%' }}
                >
                  <User size={16} /> {viewMode === 'owner' ? 'Torna a Vista Inquilino' : 'Torna a Gestione Proprietario'}
                </button>
)}
                <button
                  onClick={handleLogout}
                  title="Esci"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', backgroundColor: '#edf2f7', color: '#4a5568', border: 'none', padding: '8px 14px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '13px' }}
                >
                  <LogOut size={16} /> Esci
                </button>
            </>
          </div>
        </header>

        {viewMode === 'owner' && (
          <>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '20px',
                marginBottom: '24px',
              }}
            >
              <div
                style={{
                  backgroundColor: 'white',
                  padding: '20px',
                  borderRadius: '8px',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '16px',
                  }}
                >
                  <Calendar color="#3182ce" size={20} />
                  <h2 style={{ fontSize: '18px', margin: 0, color: '#2d3748' }}>
                    Prossima Scadenza Canone
                  </h2>
                </div>
                <div>
                  <p
                    style={{
                      fontSize: '28px',
                      fontWeight: 'bold',
                      margin: 0,
                      color: '#2d3748',
                    }}
                  >
                    € {contract?.monthly_rent}
                  </p>
                  <p
                    style={{
                      color: '#718096',
                      margin: '4px 0 0 0',
                      fontSize: '14px',
                    }}
                  >
                    Scadenza: il {contract?.due_day} del mese
                  </p>
                </div>
              </div>

              <div
                style={{
                  backgroundColor: 'white',
                  padding: '20px',
                  borderRadius: '8px',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '16px',
                  }}
                >
                  <Zap color="#d69e2e" size={20} />
                  <h2 style={{ fontSize: '18px', margin: 0, color: '#2d3748' }}>
                    Carica Nuova Bolletta / Documento PDF
                  </h2>
                </div>

                <form
                  onSubmit={handleApplyUtility}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <label style={{ fontSize: '12px', color: '#4a5568' }}>
                        Tipo Utenza / Voce
                      </label>
                      <select
                        value={billForm.type}
                        onChange={(e) =>
                          setBillForm({ ...billForm, type: e.target.value })
                        }
                        style={{
                          width: '100%',
                          padding: '8px',
                          borderRadius: '4px',
                          border: '1px solid #cbd5e0',
                        }}
                      >
                        <option value="Luce">Luce</option>
                        <option value="Gas">Gas</option>
                        <option value="Acqua">Acqua</option>
                        <option value="Internet">Internet</option>
                        <option value="Tari">Tari</option>
                        <option value="Assicurazione Casa">
                          Assicurazione Casa
                        </option>
                      </select>
                    </div>

                    <div>
                      <label style={{ fontSize: '12px', color: '#4a5568' }}>
                        Mese di Riferimento
                      </label>
                      <select
                        value={billForm.selectedMonthId}
                        onChange={(e) =>
                          setBillForm({
                            ...billForm,
                            selectedMonthId: e.target.value,
                          })
                        }
                        style={{
                          width: '100%',
                          padding: '8px',
                          borderRadius: '4px',
                          border: '1px solid #cbd5e0',
                        }}
                      >
                        <option value="">Seleziona mese...</option>
                        {payments
                          .filter((p) => p.month !== 'Settembre 2026')
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.month}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <label style={{ fontSize: '12px', color: '#4a5568' }}>
                        Totale Documento (€)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="es. 150.00"
                        value={billForm.billAmount}
                        onChange={(e) =>
                          setBillForm({
                            ...billForm,
                            billAmount: e.target.value,
                          })
                        }
                        style={{
                          width: '100%',
                          padding: '8px',
                          borderRadius: '4px',
                          border: '1px solid #cbd5e0',
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '12px', color: '#4a5568' }}>
                        Quota Inquilino (€)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="es. 75.00"
                        value={billForm.tenantShare}
                        onChange={(e) =>
                          setBillForm({
                            ...billForm,
                            tenantShare: e.target.value,
                          })
                        }
                        style={{
                          width: '100%',
                          padding: '8px',
                          borderRadius: '4px',
                          border: '1px solid #cbd5e0',
                        }}
                      />
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      marginTop: '4px',
                    }}
                  >
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        backgroundColor: '#edf2f7',
                        padding: '8px 12px',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        fontSize: '12px',
                        border: '1px dashed #cbd5e0',
                      }}
                    >
                      <Upload size={14} /> Allega PDF
                      <input
                        id="pdf-file-input"
                        type="file"
                        accept=".pdf"
                        onChange={handleFileUpload}
                        style={{ display: 'none' }}
                      />
                    </label>
                    <span
                      style={{
                        fontSize: '12px',
                        color: '#718096',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        maxWidth: '180px',
                      }}
                    >
                      {billForm.fileName || 'Nessun file'}
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={billBusy}
                    style={{
                      backgroundColor: '#3182ce',
                      color: 'white',
                      border: 'none',
                      padding: '10px',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      fontWeight: 'bold',
                      marginTop: '8px',
                    }}
                  >
                    Salva nel Database
                  </button>
                </form>
              </div>
            </div>

            <div
              style={{
                backgroundColor: 'white',
                padding: '16px',
                borderRadius: '8px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
                overflowX: 'auto',
              }}
            >
              <h2 style={{ fontSize: '16px', margin: '0 0 16px 0', color: '#2d3748' }}>
                Registro Pagamenti & Bollette (Gestione)
              </h2>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {payments.map((p) => {
                  const monthBills = billsMap[p.id] || [];
                  return (
                    <div
                      key={p.id}
                      style={{
                        border: '1px solid #e2e8f0',
                        borderRadius: '8px',
                        padding: '14px',
                        backgroundColor: '#f8fafc',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '15px', fontWeight: 'bold', color: '#1a202c' }}>
                          {p.month}
                        </span>
                        <span
                          onClick={() => togglePaymentStatus(p)}
                          style={{
                            cursor: 'pointer',
                            padding: '4px 10px',
                            borderRadius: '12px',
                            fontSize: '11px',
                            fontWeight: 'bold',
                            backgroundColor: p.status === 'Pagato' ? '#c6f6d5' : '#feebc8',
                            color: p.status === 'Pagato' ? '#22543d' : '#744210',
                          }}
                        >
                          {p.status} (Cambia)
                        </span>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', fontSize: '12px', borderTop: '1px solid #edf2f7', borderBottom: '1px solid #edf2f7', padding: '6px 0' }}>
                        <div>
                          <span style={{ color: '#718096', display: 'block', fontSize: '10px' }}>Canone</span>
                          <strong>€ {p.rent_amount}</strong>
                        </div>
                        <div>
                          <span style={{ color: '#718096', display: 'block', fontSize: '10px' }}>Utenze</span>
                          <strong>€ {p.utility_amount}</strong>
                        </div>
                        <div>
                          <span style={{ color: '#718096', display: 'block', fontSize: '10px' }}>Totale</span>
                          <strong style={{ color: '#3182ce' }}>€ {p.total}</strong>
                        </div>
                      </div>

                      <div>
                        <span style={{ fontSize: '11px', fontWeight: 'bold', color: '#4a5568', display: 'block', marginBottom: '4px' }}>
                          Allegati Singoli:
                        </span>
                        {monthBills.length > 0 ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {monthBills.map((b) => (
                              <span key={b.id} style={{ display: 'inline-flex', gap: '3px', alignItems: 'stretch' }}>
                              <a
                                href="#"
                                onClick={(e) => {
                                  e.preventDefault();
                                  openStoredFile(b.file_url);
                                }}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  fontSize: '11px',
                                  color: '#2b6cb0',
                                  textDecoration: 'none',
                                  backgroundColor: '#ebf8ff',
                                  border: '1px solid #bee3f8',
                                  padding: '3px 6px',
                                  borderRadius: '4px',
                                }}
                              >
                                <Paperclip size={10} /> {b.utility_type} (€ {b.tenant_share})
                              </a>
                                <button
                                  type="button"
                                  aria-label={`Rimuovi bolletta ${b.utility_type} del mese ${p.month}`}
                                  title="Rimuovi bolletta"
                                  disabled={billBusy}
                                  onClick={() => handleRemoveBill(p.id, p.status, b)}
                                  style={{ minWidth: '36px', minHeight: '36px', fontSize: '20px', padding: '0 6px', border: '1px solid #feb2b2', borderRadius: '4px', background: '#fff5f5', color: '#9b2c2c', cursor: billBusy ? 'default' : 'pointer' }}
                                >×</button>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span style={{ color: '#a0aec0', fontSize: '11px' }}>—</span>
                        )}
                      </div>

                      <div>
                        {p.status === 'Pagato' && receipts[p.id] ? (
                          <button
                            onClick={() => { const r = receipts[p.id]; if (r) generatePDF(r); }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '4px',
                              backgroundColor: '#edf2f7',
                              color: '#2d3748',
                              border: 'none',
                              padding: '6px 10px',
                              borderRadius: '4px',
                              cursor: 'pointer',
                              fontSize: '12px',
                              width: '100%',
                            }}
                          >
                            <Download size={14} /> Scarica PDF Ricevuta
                          </button>
                        ) : (
                          <span style={{ color: '#a0aec0', fontSize: '11px', fontStyle: 'italic', display: 'block', textAlign: 'center' }}>
                            {p.status === 'Pagato' ? 'Saldo precedente: usa il PDF originale, se già scaricato.' : 'In attesa di saldo per la ricevuta'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {viewMode === 'tenant' && (
          <div
            style={{
              backgroundColor: 'white',
              padding: '16px',
              borderRadius: '8px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                marginBottom: '20px',
                borderBottom: '1px solid #edf2f7',
                paddingBottom: '12px',
              }}
            >
              <User color="#319795" size={24} />
              <div>
                <h2 style={{ fontSize: '18px', margin: 0, color: '#2d3748' }}>
                  Benvenuto/a, {contract?.tenant_name}
                </h2>
                <p
                  style={{
                    color: '#718096',
                    margin: '2px 0 0 0',
                    fontSize: '13px',
                  }}
                >
                  Ecco il riepilogo dei tuoi pagamenti e delle bollette divise.
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {payments.map((p) => {
                const monthBills = billsMap[p.id] || [];
                return (
                  <div
                    key={p.id}
                    style={{
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      padding: '16px',
                      backgroundColor: '#f8fafc',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '16px', fontWeight: 'bold', color: '#1a202c' }}>
                        {p.month}
                      </span>
                      <span
                        style={{
                          padding: '4px 10px',
                          borderRadius: '12px',
                          fontSize: '12px',
                          fontWeight: 'bold',
                          backgroundColor: p.status === 'Pagato' ? '#c6f6d5' : '#feebc8',
                          color: p.status === 'Pagato' ? '#22543d' : '#744210',
                        }}
                      >
                        {p.status}
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', fontSize: '13px', borderTop: '1px solid #edf2f7', borderBottom: '1px solid #edf2f7', padding: '8px 0' }}>
                      <div>
                        <span style={{ color: '#718096', display: 'block', fontSize: '11px' }}>Canone</span>
                        <strong style={{ color: '#2d3748' }}>€ {p.rent_amount}</strong>
                      </div>
                      <div>
                        <span style={{ color: '#718096', display: 'block', fontSize: '11px' }}>Utenze</span>
                        <strong style={{ color: '#2d3748' }}>{p.utility_amount > 0 ? `€ ${p.utility_amount}` : '—'}</strong>
                      </div>
                      <div>
                        <span style={{ color: '#718096', display: 'block', fontSize: '11px' }}>Totale</span>
                        <strong style={{ color: '#3182ce' }}>€ {p.total}</strong>
                      </div>
                    </div>

                    <div>
                      <span style={{ fontSize: '12px', fontWeight: 'bold', color: '#4a5568', display: 'block', marginBottom: '6px' }}>
                        Bollette Separate:
                      </span>
                      {monthBills.length > 0 ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          {monthBills.map((b) => (
                            <a
                              key={b.id}
                              href="#"
                              onClick={(e) => {
                                e.preventDefault();
                                openStoredFile(b.file_url);
                              }}
                              style={{
                                color: '#2b6cb0',
                                textDecoration: 'none',
                                fontSize: '12px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontWeight: '500',
                                backgroundColor: '#ebf8ff',
                                border: '1px solid #bee3f8',
                                padding: '4px 8px',
                                borderRadius: '4px',
                              }}
                            >
                              <Paperclip size={12} /> Scarica {b.utility_type} (€ {b.tenant_share})
                            </a>
                          ))}
                        </div>
                      ) : (
                        <span style={{ color: '#a0aec0', fontSize: '12px' }}>Nessuna bolletta allegata</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '4px' }}>
                      {p.status === 'Pagato' && receipts[p.id] ? (
                        <button
                          onClick={() => { const r = receipts[p.id]; if (r) generatePDF(r); }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            backgroundColor: '#319795',
                            color: 'white',
                            border: 'none',
                            padding: '10px 14px',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            fontWeight: '500',
                            fontSize: '13px',
                            width: '100%',
                          }}
                        >
                          <Download size={14} /> Scarica Ricevuta PDF
                        </button>
                      ) : (
                        <span
                          style={{
                            color: '#a0aec0',
                            fontSize: '12px',
                            fontStyle: 'italic',
                            width: '100%',
                            textAlign: 'center',
                          }}
                        >
                          {p.status === 'Pagato' ? 'Saldo precedente: usa il PDF originale, se già scaricato.' : 'Ricevuta disponibile dopo il saldo'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              style={{
                marginTop: '30px',
                borderTop: '1px solid #edf2f7',
                paddingTop: '20px',
              }}
            >
              <h3
                style={{
                  fontSize: '16px',
                  margin: '0 0 12px 0',
                  color: '#2d3748',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <Paperclip size={18} /> Documenti dell'Immobile
              </h3>
              {documents.length === 0 ? (
                <p style={{ margin: 0, fontSize: '13px', color: '#a0aec0', fontStyle: 'italic' }}>Nessun documento disponibile.</p>
              ) : (
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                  {documents.map((d) => (
                    <a key={d.id} href="#" onClick={(e) => { e.preventDefault(); openStoredFile(d.file_url); }} style={{ backgroundColor: '#edf2f7', padding: '8px 14px', borderRadius: '6px', textDecoration: 'none', color: '#2b6cb0', fontSize: '13px', fontWeight: '500', border: '1px solid #e2e8f0' }}>
                      📄 Visualizza {d.title}
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
