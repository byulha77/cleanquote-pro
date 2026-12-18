/* ============================================================
   CleanQuote Pro — app logic
   Instant quotes for US solo cleaners, maid services & Airbnb turnovers.
   All data stays on the device (IndexedDB via db.js).
   ============================================================ */
(function () {
  'use strict';

  /* ---------------- constants ---------------- */
  var GUMROAD_URL = 'https://wnstn37.gumroad.com/l/cleanquote-pro'; // CleanQuote Pro $14.99
  var GUMROAD_SETUP_URL = 'https://wnstn37.gumroad.com/l/cleanquote-pro-setup'; // Done-For-You Setup $149

  var DEFAULT_RATES = {
    baseFee: 35,
    perBedroom: 15,
    perBathroom: 20,
    perSqft: 0.05,
    minPrice: 99,
    hourly: 45
  };

  var DEFAULT_ADDONS = {
    fridge: 35,
    oven: 35,
    windows: 45,
    laundry: 30,
    pet: 25,
    baseboards: 40
  };

  var ADDON_META = {
    fridge: { label: 'Inside Fridge' },
    oven: { label: 'Inside Oven' },
    windows: { label: 'Interior Windows' },
    laundry: { label: 'Laundry Wash & Fold' },
    pet: { label: 'Pet Hair Treatment' },
    baseboards: { label: 'Baseboards & Blinds' }
  };

  var SERVICES = {
    standard: { label: 'Standard Clean', short: 'Standard clean', mult: 1.0 },
    deep: { label: 'Deep Clean', short: 'Deep clean', mult: 1.35 },
    move: { label: 'Move-In / Move-Out', short: 'Move-in / move-out clean', mult: 1.55 },
    airbnb: { label: 'Airbnb Turnover', short: 'Airbnb turnover clean', mult: 1.15 }
  };

  var CONDITIONS = {
    light: { label: 'Light', mult: 0.9 },
    average: { label: 'Average', mult: 1.0 },
    heavy: { label: 'Heavy', mult: 1.2 }
  };

  var FREQUENCIES = {
    'one-time': { label: 'One-time', discount: 0, per: 'one-time visit' },
    weekly: { label: 'Weekly', discount: 15, per: 'per visit · every week' },
    biweekly: { label: 'Bi-Weekly', discount: 10, per: 'per visit · every 2 weeks' },
    monthly: { label: 'Monthly', discount: 5, per: 'per visit · every month' }
  };

  var LICENSE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var DEMO_PARAM = 'pro';

  /* free plan limits (v1.0.4 lock line) */
  var FREE_CLIENT_LIMIT = 3;
  var FREE_MONTHLY_INVOICE_LIMIT = 5;
  var WATERMARK_TEXT = 'CleanQuote Free';

  /* ---------------- state ---------------- */
  var settings = null;
  var clients = [];
  var jobs = [];
  var quote = null;
  var doc = null;
  var isPro = false;
  var isDemo = false;
  var editingClientId = null;
  var activeClientId = '';
  var searchTerm = '';
  var confirmAction = null;
  var saveTimer = null;

  /* ---------------- helpers ---------------- */
  function $(id) { return document.getElementById(id); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function clamp(n, lo, hi) { n = Number(n); if (!isFinite(n)) n = lo; return Math.min(hi, Math.max(lo, n)); }
  function num(v, fallback) { var n = parseFloat(v); return isFinite(n) ? n : fallback; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    var v = Math.round(Number(n || 0) * 100) / 100;
    var neg = v < 0;
    v = Math.abs(v);
    var txt = (Math.abs(v - Math.round(v)) < 0.005)
      ? Math.round(v).toLocaleString('en-US')
      : v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + '$' + txt;
  }
  function intFmt(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function todayISO(offsetDays) {
    var d = new Date();
    if (offsetDays) d.setDate(d.getDate() + offsetDays);
    return d.toISOString().slice(0, 10);
  }
  function shortDate(iso) {
    if (!iso) return '';
    var d = new Date(iso + 'T12:00:00');
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  /* ---------------- settings ---------------- */
  function defaultSettings() {
    return {
      businessName: '',
      phone: '',
      email: '',
      payment: '',
      logo: '',
      rates: Object.assign({}, DEFAULT_RATES),
      addons: Object.assign({}, DEFAULT_ADDONS),
      invoiceSeq: 1001,
      license: '',
      licenseKind: '',
      usage: { month: '', invoices: 0 },
      quote: defaultQuote(),
      lastBackup: '',
      version: 1
    };
  }

  function defaultQuote() {
    return {
      service: 'standard',
      bedrooms: 3,
      bathrooms: 2,
      sqft: 1800,
      condition: 'average',
      addons: [],
      frequency: 'one-time'
    };
  }

  function mergeSettings(raw) {
    var base = defaultSettings();
    if (!raw || typeof raw !== 'object') return base;
    var out = Object.assign(base, raw);
    out.rates = Object.assign({}, DEFAULT_RATES, raw.rates || {});
    out.addons = Object.assign({}, DEFAULT_ADDONS, raw.addons || {});
    out.quote = Object.assign(defaultQuote(), raw.quote || {});
    out.invoiceSeq = parseInt(raw.invoiceSeq, 10) || 1001;
    var rawUsage = raw.usage && typeof raw.usage === 'object' ? raw.usage : {};
    out.usage = { month: String(rawUsage.month || ''), invoices: Math.max(0, parseInt(rawUsage.invoices, 10) || 0) };
    // keep numeric fields numeric
    Object.keys(DEFAULT_RATES).forEach(function (k) { out.rates[k] = num(out.rates[k], DEFAULT_RATES[k]); });
    Object.keys(DEFAULT_ADDONS).forEach(function (k) { out.addons[k] = num(out.addons[k], DEFAULT_ADDONS[k]); });
    return out;
  }

  function persistSoon() {
    settings.quote = quote;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      DB.saveSettings(settings);
    }, 250);
  }

  function persistNow() {
    settings.quote = quote;
    clearTimeout(saveTimer);
    return DB.saveSettings(settings);
  }

  /* ---------------- pricing engine ---------------- */
  function estimateHours(bed, bath, sqft, serviceMult, condMult) {
    var h = (1.2 + bed * 0.45 + bath * 0.55 + (sqft / 1000) * 0.6) * serviceMult * condMult;
    return Math.round(h * 10) / 10;
  }

  function computeQuote(q, s) {
    s = s || settings;
    var rates = s.rates;
    var bed = clamp(q.bedrooms, 1, 6);
    var bath = clamp(q.bathrooms, 1, 5);
    var sqft = clamp(q.sqft, 200, 12000);
    var svc = SERVICES[q.service] || SERVICES.standard;
    var cond = CONDITIONS[q.condition] || CONDITIONS.average;
    var freq = FREQUENCIES[q.frequency] || FREQUENCIES['one-time'];

    var rawBase = rates.baseFee + bed * rates.perBedroom + bath * rates.perBathroom + sqft * rates.perSqft;
    var serviceAmount = Math.round(rawBase * svc.mult * cond.mult);
    var minApplied = false;
    if (serviceAmount < rates.minPrice) {
      serviceAmount = Math.round(rates.minPrice);
      minApplied = true;
    }

    var lines = [{
      label: svc.label + ' — ' + bed + ' bed / ' + bath + ' bath',
      detail: intFmt(sqft) + ' sq ft · ' + cond.label.toLowerCase() + ' condition',
      amount: serviceAmount
    }];

    var addonTotal = 0;
    (q.addons || []).forEach(function (id) {
      var price = num(s.addons[id], 0);
      if (price > 0 && ADDON_META[id]) {
        addonTotal += price;
        lines.push({ label: ADDON_META[id].label, detail: '', amount: price });
      }
    });

    var subtotal = serviceAmount + addonTotal;
    var discount = Math.round(subtotal * freq.discount / 100);
    var total = subtotal - discount;
    var hours = estimateHours(bed, bath, sqft, svc.mult, cond.mult);

    return {
      bed: bed,
      bath: bath,
      sqft: sqft,
      svc: svc,
      cond: cond,
      freq: freq,
      serviceAmount: serviceAmount,
      addonTotal: addonTotal,
      subtotal: subtotal,
      discount: discount,
      total: total,
      hours: hours,
      effectiveRate: hours > 0 ? total / hours : 0,
      minApplied: minApplied,
      lines: lines
    };
  }

  /* ---------------- license ---------------- */
  function normalizeKey(raw) {
    return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function checkChars(idx) {
    var c1 = (idx[0] * 3 + idx[2] * 5 + idx[4] * 7 + idx[6] * 11) % 32;
    var c2 = (idx[1] * 3 + idx[3] * 5 + idx[5] * 7 + idx[7] * 11) % 32;
    var c3 = (idx[0] + idx[1] + idx[2] + idx[3] + idx[4] + idx[5] + idx[6] + idx[7]) % 32;
    var c4 = (c1 * 7 + c2 * 3 + c3 * 5 + 13) % 32;
    return [c1, c2, c3, c4];
  }

  function validateKey(raw) {
    var n = normalizeKey(raw);
    if (!n) return false;
    if (n === 'TRIALDEMO') return 'demo';
    if (n.length !== 15 || n.slice(0, 3) !== 'CQP') return false;
    var payload = n.slice(3, 11);
    var check = n.slice(11);
    var payloadIdx = payload.split('').map(function (ch) { return LICENSE_ALPHABET.indexOf(ch); });
    var checkIdx = check.split('').map(function (ch) { return LICENSE_ALPHABET.indexOf(ch); });
    if (payloadIdx.indexOf(-1) !== -1 || checkIdx.indexOf(-1) !== -1) return false;
    var expected = checkChars(payloadIdx);
    for (var i = 0; i < 4; i++) {
      if (expected[i] !== checkIdx[i]) return false;
    }
    return true;
  }

  function applyProState() {
    document.body.classList.toggle('is-pro', isPro);
    var badge = $('planBadge');
    badge.textContent = isPro ? (isDemo ? 'Pro (demo)' : 'Pro') : 'Free plan';
    badge.classList.toggle('is-pro', isPro);
    var state = $('licenseState');
    if (state) state.textContent = isPro ? (isDemo ? 'Demo license' : 'Active — lifetime') : 'Free plan';
    $('upgradeBar').hidden = isPro;
    updateFreePlanUI();
  }

  /* ---------------- free plan limits ---------------- */
  function monthKey() {
    var d = new Date();
    var m = d.getMonth() + 1;
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m);
  }

  function freeInvoiceUsage() {
    var u = settings.usage || {};
    if (u.month !== monthKey()) return { month: monthKey(), invoices: 0 };
    return { month: u.month, invoices: Math.max(0, parseInt(u.invoices, 10) || 0) };
  }

  function freeInvoicesLeft() {
    if (isPro) return Infinity;
    return Math.max(0, FREE_MONTHLY_INVOICE_LIMIT - freeInvoiceUsage().invoices);
  }

  function countFreeInvoice() {
    var u = freeInvoiceUsage();
    settings.usage = { month: u.month, invoices: u.invoices + 1 };
    persistNow();
  }

  function clientsFullForFree() {
    return !isPro && clients.length >= FREE_CLIENT_LIMIT;
  }

  function updateFreePlanUI() {
    var invNote = $('invoiceFreeNote');
    if (invNote) {
      if (isPro) {
        invNote.textContent = '';
      } else {
        var left = freeInvoicesLeft();
        invNote.textContent = left > 0
          ? 'Free plan · ' + left + ' of ' + FREE_MONTHLY_INVOICE_LIMIT + ' PDF invoices left this month · Watermark on every PDF'
          : 'Free plan · ' + FREE_MONTHLY_INVOICE_LIMIT + ' of ' + FREE_MONTHLY_INVOICE_LIMIT + ' PDF invoices used this month — resets next month';
      }
    }
    var clNote = $('clientsFreeNote');
    if (clNote) {
      if (isPro) {
        clNote.textContent = '';
      } else {
        clNote.textContent = 'Free plan · ' + clients.length + ' of ' + FREE_CLIENT_LIMIT + ' clients used' +
          (clients.length >= FREE_CLIENT_LIMIT ? ' — client limit reached' : '');
      }
    }
  }

  /* ---------------- tab 1 : quote UI ---------------- */
  function syncQuoteControls() {
    qsa('#serviceGroup .seg-item').forEach(function (b) {
      var on = b.dataset.service === quote.service;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    qsa('#bedGroup .chip').forEach(function (b) {
      var on = Number(b.dataset.bed) === Number(quote.bedrooms);
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    qsa('#bathGroup .chip').forEach(function (b) {
      var on = Number(b.dataset.bath) === Number(quote.bathrooms);
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    qsa('#conditionGroup .seg-item').forEach(function (b) {
      var on = b.dataset.condition === quote.condition;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    qsa('#frequencyGroup .seg-item').forEach(function (b) {
      var on = b.dataset.frequency === quote.frequency;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    qsa('#addonList .addon').forEach(function (b) {
      var on = quote.addons.indexOf(b.dataset.addon) !== -1;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    var sq = $('sqftRange');
    sq.value = clamp(quote.sqft, Number(sq.min), Number(sq.max));
    var pct = ((sq.value - sq.min) / (sq.max - sq.min)) * 100;
    sq.style.setProperty('--pct', pct + '%');
    $('sqftInput').value = quote.sqft;

    // rates inputs
    $('rateBase').value = settings.rates.baseFee;
    $('rateBed').value = settings.rates.perBedroom;
    $('rateBath').value = settings.rates.perBathroom;
    $('rateSqft').value = settings.rates.perSqft;
    $('rateMin').value = settings.rates.minPrice;
    $('rateHourly').value = settings.rates.hourly;

    // add-on price labels
    Object.keys(ADDON_META).forEach(function (id) {
      var el = document.querySelector('.addon-price[data-price="' + id + '"]');
      if (el) el.textContent = '+' + money(settings.addons[id]).replace('$', '$');
    });
  }

  function renderQuote() {
    var c = computeQuote(quote);

    $('sizeHint').textContent = quote.bedrooms + (Number(quote.bedrooms) === 6 ? '+' : '') + ' bed · ' +
      quote.bathrooms + (Number(quote.bathrooms) === 5 ? '+' : '') + ' bath · ' + intFmt(quote.sqft) + ' sq ft';

    $('addonCount').textContent = quote.addons.length === 0
      ? 'None selected'
      : quote.addons.length + ' selected';

    $('qcService').textContent = c.svc.label + ' · ' + c.freq.label;
    $('qcTotal').textContent = money(c.total);
    $('qcPer').textContent = c.freq.per;
    $('qcHours').textContent = c.hours.toFixed(1);
    $('qcRate').textContent = money(c.effectiveRate);

    var html = '';
    c.lines.forEach(function (l) {
      html += '<li><span class="ln">' + esc(l.label) +
        (l.detail ? '<span class="det">' + esc(l.detail) + '</span>' : '') +
        '</span><span class="amt">' + money(l.amount) + '</span></li>';
    });
    if (c.discount > 0) {
      html += '<li class="is-sub"><span class="ln">Subtotal</span><span class="amt">' + money(c.subtotal) + '</span></li>';
      html += '<li class="is-disc"><span class="ln">' + esc(c.freq.label) + ' discount (' + c.freq.discount + '%)</span><span class="amt">−' + money(c.discount).replace('-', '') + '</span></li>';
    }
    if (c.minApplied) {
      html += '<li class="is-sub"><span class="ln">Minimum job price applied</span><span class="amt">' + money(settings.rates.minPrice) + '</span></li>';
    }
    html += '<li class="is-total"><span class="ln">Total ' + (quote.frequency === 'one-time' ? '' : 'per visit ') + '</span><span class="amt">' + money(c.total) + '</span></li>';
    $('qcLines').innerHTML = html;

    $('qcFoot').textContent = c.effectiveRate < settings.rates.hourly
      ? 'That is about ' + money(c.effectiveRate) + '/hr — under your ' + money(settings.rates.hourly) + '/hr target. Raise a rate if it feels thin.'
      : 'SMS-ready. Paste it straight into a text message.';
  }

  /* ---------------- copy text quote ---------------- */
  function buildTextQuote() {
    var c = computeQuote(quote);
    var biz = (settings.businessName || '').trim();
    var lines = [];
    lines.push('Hi! Here is your cleaning quote' + (biz ? ' from ' + biz : '') + ':');
    lines.push('');
    lines.push(c.svc.label + ' — ' + c.bed + ' bed / ' + c.bath + ' bath, about ' + intFmt(c.sqft) + ' sq ft (' + c.cond.label.toLowerCase() + ' condition)');
    c.lines.forEach(function (l) {
      if (l.detail === 'add-on') {
        lines.push('+ ' + l.label + ': ' + money(l.amount));
      } else {
        lines.push('+ ' + l.label + ': ' + money(l.amount));
      }
    });
    if (c.discount > 0) {
      lines.push('- ' + c.freq.label + ' discount (' + c.freq.discount + '%): -' + money(c.discount).replace('-', ''));
    }
    lines.push('');
    lines.push('TOTAL: ' + money(c.total) + ' ' + (quote.frequency === 'one-time' ? '(one-time clean)' : '(per visit, ' + c.freq.label.toLowerCase() + ')'));
    lines.push('Estimated time: about ' + c.hours.toFixed(1) + ' hours. All supplies and equipment included.');
    lines.push('');
    lines.push('Reply YES and I will get you on the schedule' + (settings.phone ? ', or text/call ' + settings.phone : '') + '.');
    if (settings.payment) lines.push('Payment: ' + settings.payment);
    return lines.join('\n');
  }

  function copyText(text) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      return ok;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast('Quote copied — paste it into a text');
      }).catch(function () {
        toast(fallback() ? 'Quote copied — paste it into a text' : 'Copy failed — select the text manually');
      });
    } else {
      toast(fallback() ? 'Quote copied — paste it into a text' : 'Copy failed — select the text manually');
    }
  }

  /* ---------------- tab 2 : invoice ---------------- */
  function newDocFromQuote(withType) {
    var c = computeQuote(quote);
    var seq = settings.invoiceSeq++;
    persistSoon();
    var type = withType || 'invoice';
    return {
      id: uid('doc'),
      type: type,
      number: (type === 'estimate' ? 'EST-' : 'INV-') + seq,
      date: todayISO(0),
      due: todayISO(14),
      tax: 0,
      clientId: activeClientId || '',
      clientName: '',
      clientPhone: '',
      clientAddress: '',
      notes: '',
      payment: settings.payment || '',
      snapshot: {
        lines: c.lines,
        subtotal: c.subtotal,
        discount: c.discount,
        discountLabel: c.freq.label + ' discount (' + c.freq.discount + '%)',
        total: c.total,
        service: c.svc.label,
        freq: c.freq.label,
        bed: c.bed,
        bath: c.bath,
        sqft: c.sqft
      }
    };
  }

  function ensureDoc() {
    if (doc) return doc;
    doc = newDocFromQuote('invoice');
    if (activeClientId) applyClientToDoc(activeClientId);
    return doc;
  }

  function syncDocInputs() {
    if (!doc) ensureDoc();
    $('docNumber').value = doc.number;
    $('docDate').value = doc.date;
    $('docDue').value = doc.due;
    $('docTax').value = doc.tax;
    $('docClientName').value = doc.clientName;
    $('docClientPhone').value = doc.clientPhone;
    $('docClientAddress').value = doc.clientAddress;
    $('docNotes').value = doc.notes;
    $('docPayment').value = doc.payment;

    qsa('#docTypeGroup .seg-item').forEach(function (b) {
      var on = b.dataset.doctype === doc.type;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    $('invoiceTitle').textContent = doc.type === 'estimate' ? 'Branded Estimate' : 'Branded Invoice';

    var sel = $('docClientSelect');
    var opts = '<option value="">— One-time customer —</option>';
    clients.slice().sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); }).forEach(function (cl) {
      opts += '<option value="' + esc(cl.id) + '">' + esc(cl.name || 'Unnamed') + (cl.address ? ' · ' + esc(cl.address.split(',')[0]) : '') + '</option>';
    });
    sel.innerHTML = opts;
    sel.value = doc.clientId || '';
  }

  function docTotals() {
    var snap = doc.snapshot;
    var base = snap.subtotal - snap.discount;
    var taxRate = clamp(doc.tax, 0, 30);
    var tax = Math.round(base * taxRate) / 100;
    var grand = Math.round((base + tax) * 100) / 100;
    return { base: base, taxRate: taxRate, tax: tax, grand: grand };
  }

  function buildInvoiceHTML(d) {
    var s = settings;
    var t = docTotals();
    var biz = s.businessName || 'Your Cleaning Business';
    var meta = [s.phone, s.email].filter(Boolean).join(' · ');
    var logo = s.logo ? '<img class="p-logo" src="' + s.logo + '" alt="">' : '';
    var kind = d.type === 'estimate' ? 'ESTIMATE' : 'INVOICE';
    var watermark = isPro ? '' :
      '<div class="p-watermark" aria-hidden="true"><span>' + WATERMARK_TEXT + '</span><span>' + WATERMARK_TEXT + '</span><span>' + WATERMARK_TEXT + '</span></div>';

    var rows = '';
    d.snapshot.lines.forEach(function (l) {
      rows += '<tr><td>' + esc(l.label) + (l.detail ? '<span class="sub">' + esc(l.detail) + '</span>' : '') +
        '</td><td class="num">' + money(l.amount) + '</td></tr>';
    });

    var totals = '<div class="p-trow"><span>Subtotal</span><span>' + money(d.snapshot.subtotal) + '</span></div>';
    if (d.snapshot.discount > 0) {
      totals += '<div class="p-trow"><span>' + esc(d.snapshot.discountLabel) + '</span><span>-' + money(d.snapshot.discount).replace('-', '') + '</span></div>';
    }
    if (t.tax > 0) {
      totals += '<div class="p-trow"><span>Tax (' + t.taxRate + '%)</span><span>' + money(t.tax) + '</span></div>';
    }
    totals += '<div class="p-trow grand"><span>Total due</span><span>' + money(t.grand) + '</span></div>';

    return watermark +
      '' +
      '<div class="p-head">' +
        '<div class="p-brand">' + logo +
          '<div><div class="p-biz-name">' + esc(biz) + '</div>' +
          '<div class="p-biz-meta">' + esc(meta || 'Add your phone & email in Settings') + '</div></div>' +
        '</div>' +
        '<div class="p-doc">' +
          '<div class="p-doc-kind">' + kind + '</div>' +
          '<div class="p-doc-num">' + esc(d.number) + '</div>' +
          '<div class="p-doc-date">Issued ' + esc(shortDate(d.date)) + '</div>' +
          '<div class="p-doc-date">' + (d.type === 'estimate' ? 'Valid until ' : 'Due ') + esc(shortDate(d.due)) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="p-to">' +
        '<div class="p-to-block">' +
          '<div class="p-label">' + (d.type === 'estimate' ? 'Prepared for' : 'Bill to') + '</div>' +
          '<div class="p-to-name">' + esc(d.clientName || 'Customer') + '</div>' +
          '<div class="p-to-meta">' + esc([d.clientPhone, d.clientAddress].filter(Boolean).join('<br>') || '') .replace(/&lt;br&gt;/g, '<br>') + '</div>' +
        '</div>' +
        '<div class="p-to-block" style="text-align:right">' +
          '<div class="p-label">Service</div>' +
          '<div class="p-to-name">' + esc(d.snapshot.service) + '</div>' +
          '<div class="p-to-meta">' + d.snapshot.bed + ' bed / ' + d.snapshot.bath + ' bath · ' + intFmt(d.snapshot.sqft) + ' sq ft<br>' + esc(d.snapshot.freq) + '</div>' +
        '</div>' +
      '</div>' +
      '<table><thead><tr><th>Description</th><th class="num">Amount</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="p-totals">' + totals + '</div>' +
      ((d.notes || d.payment) ? '<div class="p-notes">' +
        (d.payment ? '<p><b>Payment:</b> ' + esc(d.payment) + '</p>' : '') +
        (d.notes ? '<p><b>Notes:</b> ' + esc(d.notes) + '</p>' : '') +
      '</div>' : '') +
      '<div class="p-thanks">Thank you for your business!</div>' +
      '<div class="p-parties">' + esc(biz) + (s.phone ? ' · ' + esc(s.phone) : '') + ' · ' + esc(d.number) + '</div>';
  }

  function renderDocLines() {
    ensureDoc();
    var html = '';
    doc.snapshot.lines.forEach(function (l) {
      html += '<li><span class="ln">' + esc(l.label) +
        (l.detail ? '<span class="det">' + esc(l.detail) + '</span>' : '') +
        '</span><span class="amt">' + money(l.amount) + '</span></li>';
    });
    var t = docTotals();
    if (doc.snapshot.discount > 0) {
      html += '<li class="is-sub"><span class="ln">Subtotal</span><span class="amt">' + money(doc.snapshot.subtotal) + '</span></li>';
      html += '<li class="is-disc"><span class="ln">' + esc(doc.snapshot.discountLabel) + '</span><span class="amt">−' + money(doc.snapshot.discount).replace('-', '') + '</span></li>';
    }
    if (t.tax > 0) {
      html += '<li class="is-sub"><span class="ln">Tax (' + t.taxRate + '%)</span><span class="amt">' + money(t.tax) + '</span></li>';
    }
    html += '<li class="is-total"><span class="ln">Total</span><span class="amt">' + money(t.grand) + '</span></li>';
    $('invLines').innerHTML = html;
    $('invoicePreview').innerHTML = buildInvoiceHTML(doc);
    updateFreePlanUI();
  }

  function renderInvoice() {
    ensureDoc();
    syncDocInputs();
    $('invItemsHint').textContent = doc.snapshot.lines.length + ' item' + (doc.snapshot.lines.length === 1 ? '' : 's');
    renderDocLines();
  }

  function printInvoice() {
    ensureDoc();
    if (!isPro && freeInvoiceUsage().invoices >= FREE_MONTHLY_INVOICE_LIMIT) {
      toast('Free plan: 5 invoices this month used — upgrade to Pro for unlimited');
      openUpgrade();
      updateFreePlanUI();
      return;
    }
    $('printRoot').innerHTML = '<div class="paper">' + buildInvoiceHTML(doc) + '</div>';
    var prevTitle = document.title;
    document.title = [doc.number, doc.clientName || (settings.businessName || 'CleanQuote Pro')].filter(Boolean).join(' - ');
    var restore = function () {
      document.title = prevTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    if (!isPro) {
      countFreeInvoice();
      updateFreePlanUI();
    }
    window.print();
    setTimeout(restore, 5000);
  }

  /* ---------------- tab 3 : clients ---------------- */
  function clientById(id) {
    for (var i = 0; i < clients.length; i++) if (clients[i].id === id) return clients[i];
    return null;
  }

  function jobsFor(clientId) {
    return jobs.filter(function (j) { return j.clientId === clientId; })
      .sort(function (a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); });
  }

  function billedTotal(clientId) {
    return jobsFor(clientId).reduce(function (sum, j) {
      return sum + (j.status === 'paid' ? Number(j.grand || 0) : 0);
    }, 0);
  }

  function applyClientToDoc(clientId) {
    var cl = clientById(clientId);
    ensureDoc();
    doc.clientId = clientId || '';
    if (cl) {
      doc.clientName = cl.name || '';
      doc.clientPhone = cl.phone || '';
      doc.clientAddress = cl.address || '';
    }
    activeClientId = clientId || '';
  }

  function renderClients() {
    var paidTotal = jobs.reduce(function (s, j) { return s + (j.status === 'paid' ? Number(j.grand || 0) : 0); }, 0);
    var openJobs = jobs.filter(function (j) { return j.status !== 'paid'; }).length;
    $('crmStats').innerHTML =
      '<div class="stat"><b>' + clients.length + '</b><span>Clients</span></div>' +
      '<div class="stat"><b>' + openJobs + '</b><span>Open jobs</span></div>' +
      '<div class="stat"><b>' + money(paidTotal) + '</b><span>Collected</span></div>';

    var term = searchTerm.trim().toLowerCase();
    var list = clients.slice().sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
    if (term) {
      list = list.filter(function (c) {
        return [c.name, c.phone, c.address, c.gate, c.notes].filter(Boolean).join(' ').toLowerCase().indexOf(term) !== -1;
      });
    }

    if (!list.length) {
      $('clientList').innerHTML = '<div class="empty"><b>' + (clients.length ? 'No matches' : 'No clients yet') + '</b>' +
        (clients.length ? 'Try a different search.' : 'Add your first client to keep gate codes, pet notes and invoices together.') + '</div>';
      return;
    }

    var html = '';
    list.forEach(function (c) {
      var cj = jobsFor(c.id);
      var billed = billedTotal(c.id);
      var tags = '';
      if (c.gate) tags += '<span class="tag gate">🔑 ' + esc(c.gate) + '</span>';
      if (c.freq) tags += '<span class="tag freq">' + esc((FREQUENCIES[c.freq] || {}).label || c.freq) + '</span>';
      if (c.notes) tags += '<span class="tag pet">🐾 Pet / access</span>';

      var jobHtml = '';
      cj.slice(0, 4).forEach(function (j) {
        jobHtml += '<div class="job">' +
          '<div class="j-l"><b>' + money(j.grand) + '</b> <span class="j-num">' + esc(j.number) + ' · ' + esc(shortDate(j.date)) + '</span></div>' +
          '<select class="status ' + esc(j.status) + '" data-job-status="' + esc(j.id) + '" aria-label="Job status">' +
            '<option value="draft"' + (j.status === 'draft' ? ' selected' : '') + '>Draft</option>' +
            '<option value="sent"' + (j.status === 'sent' ? ' selected' : '') + '>Sent</option>' +
            '<option value="paid"' + (j.status === 'paid' ? ' selected' : '') + '>Paid</option>' +
          '</select>' +
        '</div>';
      });

      html += '<div class="client-card" data-client="' + esc(c.id) + '">' +
        '<div class="cc-top">' +
          '<div><div class="cc-name">' + esc(c.name || 'Unnamed client') + '</div>' +
          '<div class="cc-sub">' + esc([c.phone, c.address].filter(Boolean).join(' · ') || 'No contact details') + '</div></div>' +
          '<div class="cc-billed"><b>' + money(billed) + '</b><span>Paid</span></div>' +
        '</div>' +
        (tags ? '<div class="cc-tags">' + tags + '</div>' : '') +
        (c.notes ? '<div class="cc-note">' + esc(c.notes) + '</div>' : '') +
        (jobHtml ? '<div class="cc-jobs">' + jobHtml + '</div>' : '') +
        '<div class="cc-actions">' +
          '<button type="button" class="btn btn-ghost btn-xs" data-edit-client="' + esc(c.id) + '">Edit</button>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-quote-client="' + esc(c.id) + '">New quote</button>' +
          '<button type="button" class="btn btn-ghost btn-xs btn-danger" data-del-client="' + esc(c.id) + '">Delete</button>' +
        '</div>' +
      '</div>';
    });
    $('clientList').innerHTML = html;
    updateFreePlanUI();
  }

  function openClientForm(client) {
    if (!client && clientsFullForFree()) {
      toast('Free plan includes up to ' + FREE_CLIENT_LIMIT + ' clients — upgrade to Pro for unlimited');
      openUpgrade();
      return;
    }
    editingClientId = client ? client.id : null;
    $('clientFormTitle').textContent = client ? 'Edit client' : 'New client';
    $('clName').value = client ? client.name || '' : '';
    $('clPhone').value = client ? client.phone || '' : '';
    $('clAddress').value = client ? client.address || '' : '';
    $('clGate').value = client ? client.gate || '' : '';
    $('clFreq').value = client ? client.freq || 'biweekly' : 'biweekly';
    $('clNotes').value = client ? client.notes || '' : '';
    $('clientFormCard').hidden = false;
    $('clientFormCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('clName').focus();
  }

  function closeClientForm() {
    $('clientFormCard').hidden = true;
    editingClientId = null;
  }

  function saveClientFromForm() {
    var name = $('clName').value.trim();
    if (!name) { toast('Add a client name first'); $('clName').focus(); return; }
    if (clientsFullForFree() && !(editingClientId && clientById(editingClientId))) {
      closeClientForm();
      toast('Free plan includes up to ' + FREE_CLIENT_LIMIT + ' clients — upgrade to Pro for unlimited');
      openUpgrade();
      return;
    }
    var rec;
    if (editingClientId && clientById(editingClientId)) {
      rec = clientById(editingClientId);
    } else {
      rec = { id: uid('cl'), createdAt: new Date().toISOString() };
      clients.push(rec);
    }
    rec.name = name;
    rec.phone = $('clPhone').value.trim();
    rec.address = $('clAddress').value.trim();
    rec.gate = $('clGate').value.trim();
    rec.freq = $('clFreq').value || 'biweekly';
    rec.notes = $('clNotes').value.trim();
    rec.updatedAt = new Date().toISOString();
    var wasEdit = !!editingClientId;
    DB.put('clients', rec);
    closeClientForm();
    renderClients();
    if (doc && doc.clientId === rec.id) { applyClientToDoc(rec.id); renderInvoice(); }
    toast(wasEdit ? 'Client updated' : 'Client saved');
  }

  function deleteClient(id) {
    var cl = clientById(id);
    if (!cl) return;
    askConfirm('Delete ' + (cl.name || 'this client') + '? Their saved jobs stay in your history but are unlinked.', function () {
      clients = clients.filter(function (c) { return c.id !== id; });
      DB.remove('clients', id);
      jobs.forEach(function (j) { if (j.clientId === id) { j.clientId = ''; DB.put('quotes', j); } });
      if (doc && doc.clientId === id) { doc.clientId = ''; renderInvoice(); }
      renderClients();
      toast('Client deleted');
    });
  }

  /* ---------------- tab 4 : settings ---------------- */
  function syncSettingsInputs() {
    $('bizName').value = settings.businessName || '';
    $('bizPhone').value = settings.phone || '';
    $('bizEmail').value = settings.email || '';
    $('bizPayment').value = settings.payment || '';
    $('addonFridge').value = settings.addons.fridge;
    $('addonOven').value = settings.addons.oven;
    $('addonWindows').value = settings.addons.windows;
    $('addonLaundry').value = settings.addons.laundry;
    $('addonPet').value = settings.addons.pet;
    $('addonBaseboards').value = settings.addons.baseboards;
    $('licenseInput').value = settings.license || '';
    $('storageState').textContent = DB.mode() === 'indexeddb' ? 'IndexedDB' : 'Browser storage (fallback)';
    $('backupMeta').textContent = settings.lastBackup ? 'Last backup: ' + shortDate(settings.lastBackup.slice(0, 10)) : 'No backup yet.';
    var lp = $('logoPreview');
    lp.innerHTML = settings.logo ? '<img src="' + settings.logo + '" alt="Logo preview">' : 'Logo';
  }

  /* ---------------- backup ---------------- */
  function buildBackup() {
    return {
      app: 'CleanQuote Pro',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: [{ key: 'app', value: settings }],
      clients: clients,
      quotes: jobs
    };
  }

  function exportBackup() {
    var data = JSON.stringify(buildBackup(), null, 2);
    var blob = new Blob([data], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'cleanquote-backup-' + todayISO(0) + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    settings.lastBackup = new Date().toISOString();
    persistNow();
    syncSettingsInputs();
    toast('Backup saved to your Downloads');
  }

  function importBackup(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var parsed;
      try {
        parsed = JSON.parse(String(reader.result));
      } catch (e) {
        toast('That file is not valid JSON');
        return;
      }
      if (!parsed || (parsed.app && parsed.app !== 'CleanQuote Pro')) {
        toast('That is not a CleanQuote Pro backup');
        return;
      }
      var snapshot = {
        settings: Array.isArray(parsed.settings) ? parsed.settings
          : (parsed.settings ? [{ key: 'app', value: parsed.settings }] : []),
        clients: Array.isArray(parsed.clients) ? parsed.clients : [],
        quotes: Array.isArray(parsed.quotes) ? parsed.quotes : []
      };
      var nClients = snapshot.clients.length;
      var nJobs = snapshot.quotes.length;
      askConfirm('Replace everything on this device with this backup? (' + nClients + ' clients, ' + nJobs + ' jobs)', function () {
        DB.replaceAll(snapshot, false).then(function () {
          toast('Backup restored — reloading');
          setTimeout(function () { location.reload(); }, 700);
        });
      });
    };
    reader.onerror = function () { toast('Could not read that file'); };
    reader.readAsText(file);
  }

  function compressLogo(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var max = 320;
          var w = img.width;
          var h = img.height;
          var scale = Math.min(1, max / Math.max(w, h));
          w = Math.round(w * scale);
          h = Math.round(h * scale);
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          var isPng = /png/i.test(file.type || '');
          resolve(canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', 0.9));
        };
        img.onerror = function () { reject(new Error('bad image')); };
        img.src = String(reader.result);
      };
      reader.onerror = function () { reject(new Error('read failed')); };
      reader.readAsDataURL(file);
    });
  }

  /* ---------------- confirm sheet ---------------- */
  function askConfirm(text, action) {
    $('confirmText').textContent = text;
    confirmAction = action;
    $('confirmSheet').hidden = false;
  }
  function closeConfirm() {
    $('confirmSheet').hidden = true;
    confirmAction = null;
  }

  /* ---------------- navigation ---------------- */
  function setTab(name) {
    qsa('.view').forEach(function (v) { v.classList.toggle('is-active', v.dataset.view === name); });
    qsa('.tab').forEach(function (t) {
      var on = t.dataset.goto === name;
      t.classList.toggle('is-active', on);
      if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    if (name === 'invoice') renderInvoice();
    if (name === 'clients') renderClients();
    if (name === 'settings') syncSettingsInputs();
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }

  /* ---------------- save job ---------------- */
  function saveDocToHistory() {
    ensureDoc();
    var t = docTotals();
    var existing = null;
    for (var i = 0; i < jobs.length; i++) {
      if (jobs[i].number === doc.number) { existing = jobs[i]; break; }
    }
    var rec = existing || {
      id: uid('job'),
      number: doc.number,
      createdAt: new Date().toISOString(),
      status: 'draft'
    };
    rec.type = doc.type;
    rec.clientId = doc.clientId || '';
    rec.clientName = doc.clientName || '';
    rec.clientPhone = doc.clientPhone || '';
    rec.clientAddress = doc.clientAddress || '';
    rec.date = doc.date;
    rec.due = doc.due;
    rec.notes = doc.notes;
    rec.items = doc.snapshot.lines;
    rec.subtotal = doc.snapshot.subtotal;
    rec.discount = doc.snapshot.discount;
    rec.discountLabel = doc.snapshot.discountLabel;
    rec.tax = t.tax;
    rec.taxRate = t.taxRate;
    rec.grand = t.grand;
    rec.updatedAt = new Date().toISOString();

    // auto-attach a client record so the job is not orphaned
    var createdClient = false;
    var clientLimitHit = false;
    if (!rec.clientId && rec.clientName) {
      var match = null;
      for (var k = 0; k < clients.length; k++) {
        if ((clients[k].name || '').toLowerCase() === rec.clientName.toLowerCase()) { match = clients[k]; break; }
      }
      if (match) {
        rec.clientId = match.id;
      } else if (clientsFullForFree()) {
        rec.clientId = '';
        clientLimitHit = true;
      } else {
        var newCl = {
          id: uid('cl'),
          name: rec.clientName,
          phone: rec.clientPhone,
          address: rec.clientAddress,
          gate: '',
          freq: quote.frequency || 'one-time',
          notes: '',
          createdAt: new Date().toISOString()
        };
        clients.push(newCl);
        DB.put('clients', newCl);
        rec.clientId = newCl.id;
        createdClient = true;
      }
    }

    if (!existing) jobs.push(rec);
    DB.put('quotes', rec);
    renderInvoice();
    toast('Saved to job history' + (createdClient ? ' · client added' : '') +
      (clientLimitHit ? ' · Free plan keeps up to ' + FREE_CLIENT_LIMIT + ' clients' : ''));
  }

  /* ---------------- init ---------------- */
  function bindEvents() {
    // tabs and header badge
    qsa('[data-goto]').forEach(function (b) {
      b.addEventListener('click', function () { setTab(b.dataset.goto); });
    });

    // service / condition / frequency / doc type
    qsa('#serviceGroup .seg-item').forEach(function (b) {
      b.addEventListener('click', function () {
        quote.service = b.dataset.service;
        syncQuoteControls(); renderQuote(); persistSoon();
      });
    });
    qsa('#conditionGroup .seg-item').forEach(function (b) {
      b.addEventListener('click', function () {
        quote.condition = b.dataset.condition;
        syncQuoteControls(); renderQuote(); persistSoon();
      });
    });
    qsa('#frequencyGroup .seg-item').forEach(function (b) {
      b.addEventListener('click', function () {
        quote.frequency = b.dataset.frequency;
        syncQuoteControls(); renderQuote(); persistSoon();
      });
    });
    qsa('#docTypeGroup .seg-item').forEach(function (b) {
      b.addEventListener('click', function () {
        ensureDoc();
        var type = b.dataset.doctype;
        if (doc.type !== type) {
          doc.type = type;
          doc.number = doc.number.replace(/^(INV|EST)-/, type === 'estimate' ? 'EST-' : 'INV-');
        }
        syncDocInputs(); renderInvoice();
      });
    });

    // bedrooms / bathrooms
    qsa('#bedGroup .chip').forEach(function (b) {
      b.addEventListener('click', function () {
        quote.bedrooms = Number(b.dataset.bed);
        syncQuoteControls(); renderQuote(); persistSoon();
      });
    });
    qsa('#bathGroup .chip').forEach(function (b) {
      b.addEventListener('click', function () {
        quote.bathrooms = Number(b.dataset.bath);
        syncQuoteControls(); renderQuote(); persistSoon();
      });
    });

    // sq ft
    $('sqftRange').addEventListener('input', function () {
      quote.sqft = Number(this.value);
      syncQuoteControls(); renderQuote(); persistSoon();
    });
    $('sqftInput').addEventListener('input', function () {
      var v = num(this.value, 0);
      quote.sqft = clamp(v, 200, 12000);
      var sq = $('sqftRange');
      sq.value = clamp(quote.sqft, Number(sq.min), Number(sq.max));
      sq.style.setProperty('--pct', ((sq.value - sq.min) / (sq.max - sq.min)) * 100 + '%');
      renderQuote(); persistSoon();
    });
    $('sqftInput').addEventListener('blur', function () {
      this.value = quote.sqft;
    });

    // add-ons
    qsa('#addonList .addon').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.addon;
        var i = quote.addons.indexOf(id);
        if (i === -1) quote.addons.push(id); else quote.addons.splice(i, 1);
        syncQuoteControls(); renderQuote(); persistSoon();
      });
    });

    // rates
    [['rateBase', 'baseFee', 0, 500], ['rateBed', 'perBedroom', 0, 300], ['rateBath', 'perBathroom', 0, 300],
     ['rateSqft', 'perSqft', 0, 3], ['rateMin', 'minPrice', 0, 3000], ['rateHourly', 'hourly', 0, 500]
    ].forEach(function (spec) {
      var el = $(spec[0]);
      el.addEventListener('input', function () {
        var v = num(this.value, DEFAULT_RATES[spec[1]]);
        settings.rates[spec[1]] = spec[1] === 'perSqft' ? clamp(v, spec[2], spec[3]) : Math.round(clamp(v, spec[2], spec[3]));
        renderQuote(); persistSoon();
      });
      el.addEventListener('blur', function () { this.value = settings.rates[spec[1]]; });
    });

    $('resetRates').addEventListener('click', function () {
      settings.rates = Object.assign({}, DEFAULT_RATES);
      syncQuoteControls(); renderQuote(); persistNow();
      toast('Rates reset to the recommended US defaults');
    });

    // quote actions
    $('copyQuoteBtn').addEventListener('click', function () { copyText(buildTextQuote()); });
    $('invoiceFromQuoteBtn').addEventListener('click', function () {
      doc = newDocFromQuote('invoice');
      if (activeClientId) applyClientToDoc(activeClientId);
      setTab('invoice');
      renderInvoice();
      toast('Invoice created from this quote');
    });

    // upgrade sheet
    qsa('[data-open-upgrade]').forEach(function (b) { b.addEventListener('click', openUpgrade); });
    qsa('[data-close-sheet]').forEach(function (b) {
      b.addEventListener('click', function () {
        $('upgradeSheet').hidden = true;
        closeConfirm();
      });
    });
    $('sheetEnterKey').addEventListener('click', function () {
      $('upgradeSheet').hidden = true;
      setTab('settings');
      $('licenseInput').focus();
      $('licenseInput').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    // invoice inputs
    var bindDocText = function (id, key, isNum) {
      $(id).addEventListener('input', function () {
        ensureDoc();
        doc[key] = isNum ? num(this.value, 0) : this.value;
        renderDocLines();
      });
    };
    bindDocText('docNumber', 'number');
    bindDocText('docDate', 'date');
    bindDocText('docDue', 'due');
    bindDocText('docTax', 'tax', true);
    bindDocText('docClientName', 'clientName');
    bindDocText('docClientPhone', 'clientPhone');
    bindDocText('docClientAddress', 'clientAddress');
    bindDocText('docNotes', 'notes');
    bindDocText('docPayment', 'payment');

    $('docClientSelect').addEventListener('change', function () {
      applyClientToDoc(this.value);
      syncDocInputs();
      renderDocLines();
    });
    $('clearClientBtn').addEventListener('click', function () {
      applyClientToDoc('');
      doc.clientName = doc.clientPhone = doc.clientAddress = '';
      syncDocInputs();
      renderDocLines();
    });
    $('printBtn').addEventListener('click', printInvoice);
    $('saveDocBtn').addEventListener('click', saveDocToHistory);

    // clients
    $('addClientBtn').addEventListener('click', function () {
      if (clientsFullForFree()) {
        toast('Free plan includes up to ' + FREE_CLIENT_LIMIT + ' clients — upgrade to Pro for unlimited');
        openUpgrade();
        return;
      }
      openClientForm(null);
    });
    $('cancelClientBtn').addEventListener('click', closeClientForm);
    $('saveClientBtn').addEventListener('click', saveClientFromForm);
    $('clientSearch').addEventListener('input', function () {
      searchTerm = this.value;
      renderClients();
    });

    $('clientList').addEventListener('click', function (e) {
      var t = e.target.closest('[data-edit-client],[data-quote-client],[data-del-client]');
      if (!t) return;
      if (t.dataset.editClient) openClientForm(clientById(t.dataset.editClient));
      if (t.dataset.delClient) deleteClient(t.dataset.delClient);
      if (t.dataset.quoteClient) {
        var cl = clientById(t.dataset.quoteClient);
        if (!cl) return;
        activeClientId = cl.id;
        quote.frequency = cl.freq || 'monthly';
        syncQuoteControls(); renderQuote(); persistSoon();
        doc = null;
        setTab('quote');
        toast('Quote for ' + (cl.name || 'client') + ' · ' + ((FREQUENCIES[cl.freq] || {}).label || 'one-time'));
      }
    });
    $('clientList').addEventListener('change', function (e) {
      var sel = e.target.closest('[data-job-status]');
      if (!sel) return;
      var id = sel.dataset.jobStatus;
      for (var i = 0; i < jobs.length; i++) {
        if (jobs[i].id === id) {
          jobs[i].status = sel.value;
          DB.put('quotes', jobs[i]);
          break;
        }
      }
      sel.className = 'status ' + sel.value;
      renderClients();
      toast('Marked as ' + sel.value);
    });

    // settings : branding
    [['bizName', 'businessName'], ['bizPhone', 'phone'], ['bizEmail', 'email'], ['bizPayment', 'payment']].forEach(function (pair) {
      $(pair[0]).addEventListener('input', function () {
        settings[pair[1]] = this.value;
        persistSoon();
        if (doc) $('invoicePreview').innerHTML = buildInvoiceHTML(doc);
      });
    });

    // add-on prices
    [['addonFridge', 'fridge'], ['addonOven', 'oven'], ['addonWindows', 'windows'],
     ['addonLaundry', 'laundry'], ['addonPet', 'pet'], ['addonBaseboards', 'baseboards']
    ].forEach(function (pair) {
      $(pair[0]).addEventListener('input', function () {
        settings.addons[pair[1]] = Math.round(clamp(num(this.value, 0), 0, 500));
        syncQuoteControls(); renderQuote(); persistSoon();
      });
      $(pair[0]).addEventListener('blur', function () { this.value = settings.addons[pair[1]]; });
    });

    // logo
    $('logoInput').addEventListener('change', function () {
      var f = this.files && this.files[0];
      if (!f) return;
      compressLogo(f).then(function (dataUrl) {
        if (dataUrl.length > 700000) { toast('Logo too large — try a smaller PNG'); return; }
        settings.logo = dataUrl;
        persistNow();
        syncSettingsInputs();
        if (doc) $('invoicePreview').innerHTML = buildInvoiceHTML(doc);
        toast('Logo saved');
      }).catch(function () { toast('Could not read that image'); });
      this.value = '';
    });
    $('removeLogoBtn').addEventListener('click', function () {
      settings.logo = '';
      persistNow();
      syncSettingsInputs();
      if (doc) $('invoicePreview').innerHTML = buildInvoiceHTML(doc);
      toast('Logo removed');
    });

    // license
    $('activateBtn').addEventListener('click', function () {
      var raw = $('licenseInput').value.trim();
      var result = validateKey(raw);
      if (!result) { toast('That key is not valid — check for typos'); return; }
      settings.license = raw.toUpperCase();
      settings.licenseKind = result === 'demo' ? 'demo' : 'paid';
      persistNow();
      isPro = true;
      isDemo = result === 'demo';
      applyProState();
      syncSettingsInputs();
      toast(isDemo ? 'Demo mode on — everything unlocked' : 'Pro unlocked. Thank you!');
      setTab('invoice');
    });
    $('deactivateBtn').addEventListener('click', function () {
      askConfirm('Deactivate Pro on this device? Your data stays; the watermark and free-plan limits come back.', function () {
        settings.license = '';
        settings.licenseKind = '';
        persistNow();
        isPro = false;
        isDemo = false;
        applyProState();
        syncSettingsInputs();
        toast('Pro deactivated');
      });
    });

    // backup (Pro) — free plan keeps data on the device only
    $('exportBtn').addEventListener('click', function () {
      if (!isPro) {
        toast('JSON backup & restore is part of Pro');
        openUpgrade();
        return;
      }
      exportBackup();
    });
    $('importInput').addEventListener('change', function () {
      if (!isPro) {
        toast('JSON backup & restore is part of Pro');
        openUpgrade();
        this.value = '';
        return;
      }
      var f = this.files && this.files[0];
      if (f) importBackup(f);
      this.value = '';
    });

    $('wipeBtn').addEventListener('click', function () {
      askConfirm('Erase all clients, quotes and settings on this device? Export a backup first if unsure.', function () {
        DB.clearAll().then(function () {
          try { localStorage.clear(); } catch (e) { /* noop */ }
          toast('All data erased');
          setTimeout(function () { location.reload(); }, 600);
        });
      });
    });

    // confirm sheet
    $('confirmYes').addEventListener('click', function () {
      var act = confirmAction;
      closeConfirm();
      if (act) act();
    });

    // keyboard escape closes sheets
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        $('upgradeSheet').hidden = true;
        closeConfirm();
      }
    });
  }

  function openUpgrade() {
    $('upgradeSheet').hidden = false;
  }

  /* ---------------- boot ---------------- */
  function boot() {
    var params = new URLSearchParams(location.search || '');
    Promise.all([DB.getSettings(), DB.getAll('clients'), DB.getAll('quotes')]).then(function (res) {
      settings = mergeSettings(res[0]);
      clients = res[1] || [];
      jobs = res[2] || [];
      quote = Object.assign(defaultQuote(), settings.quote || {});
      quote.addons = Array.isArray(quote.addons) ? quote.addons.filter(function (id) { return !!ADDON_META[id]; }) : [];
      quote.bedrooms = clamp(quote.bedrooms, 1, 6);
      quote.bathrooms = clamp(quote.bathrooms, 1, 5);
      quote.sqft = clamp(quote.sqft, 200, 12000);

      var keyResult = validateKey(settings.license);
      isDemo = keyResult === 'demo';
      isPro = !!keyResult;
      if (params.get('demo') === DEMO_PARAM) { isPro = true; isDemo = true; }
      applyProState();

      bindEvents();
      syncQuoteControls();
      renderQuote();
      syncSettingsInputs();
      renderClients();
      if (isPro) { ensureDoc(); renderInvoice(); }
      else { $('upgradeBar').hidden = false; }
      updateFreePlanUI();

      // first-run nudge
      if (!settings.businessName) {
        $('qcFoot').textContent = 'SMS-ready. Add your business name in Settings so every quote is branded.';
      }

      // service worker for offline use (registered immediately so it is not
      // missed when the page event has already fired)
      if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
        navigator.serviceWorker.register('sw.js').catch(function () { /* offline caching unavailable */ });
      }

      document.body.dataset.ready = 'true';
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
