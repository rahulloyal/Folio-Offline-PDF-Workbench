(function () {
  var activeCurrency = 'INR';

  function resolveApiBase() {
    if (typeof window.FOLIO_PAYMENT_API_BASE === 'string' && window.FOLIO_PAYMENT_API_BASE.trim()) {
      return window.FOLIO_PAYMENT_API_BASE.trim().replace(/\/+$/, '');
    }
    var meta = document.querySelector('meta[name="folio-payment-api"]');
    if (meta && meta.getAttribute('content') && meta.getAttribute('content').trim()) {
      return meta.getAttribute('content').trim().replace(/\/+$/, '');
    }
    var host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return window.location.port === '3000' ? '' : 'http://localhost:3000';
    }
    return '';
  }

  function showStatus(message, isError) {
    var el = document.getElementById('rzp-status');
    if (!el) return;
    el.style.display = 'block';
    el.style.borderColor = isError ? 'rgba(180, 35, 24, 0.35)' : 'rgba(22, 101, 52, 0.35)';
    el.style.background = isError ? '#fef2f2' : '#f0fdf4';
    el.style.color = isError ? '#991b1b' : '#166534';
    el.textContent = message;
  }

  function setCurrency(nextCurrency) {
    activeCurrency = nextCurrency === 'USD' ? 'USD' : 'INR';
    var currencyBtns = document.querySelectorAll('.currency-btn');
    for (var i = 0; i < currencyBtns.length; i++) {
      var btn = currencyBtns[i];
      var selected = btn.getAttribute('data-currency') === activeCurrency;
      btn.classList.toggle('active', selected);
      btn.style.background = selected ? '#141414' : 'transparent';
      btn.style.color = selected ? '#ffffff' : '#141414';
    }
  }

  function planAmount(tier, currency) {
    var amounts = {
      dayPass: { INR: 2900, USD: 199, label: { INR: 'Folio 24-Hour Pass (₹29)', USD: 'Folio 24-Hour Pass ($1.99)' } },
      monthly: { INR: 24900, USD: 599, label: { INR: 'Folio Monthly Plan (₹249)', USD: 'Folio Monthly Plan ($5.99)' } },
      yearly: { INR: 139900, USD: 3499, label: { INR: 'Folio Annual Plan (₹1,399)', USD: 'Folio Annual Plan ($34.99)' } }
    };
    var item = amounts[tier] || amounts.monthly;
    return {
      amount: item[currency] || item.INR,
      label: (item.label && item.label[currency]) || 'Folio Plan'
    };
  }

  async function startCheckout(btn) {
    var apiBase = resolveApiBase();
    var tier = btn.getAttribute('data-tier') || 'monthly';
    var spec = planAmount(tier, activeCurrency);
    var emailInput = document.getElementById('folio-checkout-email');
    var email = emailInput && emailInput.value ? emailInput.value.trim() : '';

    if (typeof window.Razorpay !== 'function') {
      showStatus('Razorpay Checkout script failed to load. Please check your internet connection.', true);
      return;
    }

    var originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Creating order...';

    try {
      var orderResp = await fetch(apiBase + '/api/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: spec.amount,
          currency: activeCurrency,
          tier: tier,
          email: email,
          receipt: 'folio_web_' + tier + '_' + Date.now()
        })
      });

      var orderData = {};
      try {
        orderData = await orderResp.json();
      } catch (_) {}

      if (!orderResp.ok || !orderData.order_id || !orderData.key_id) {
        var msg = orderData.error ||
          'Backend server (/api/create-order) not connected on this static host. Deploy the /api backend or run server/index.js locally.';
        showStatus(msg, true);
        return;
      }

      var rzp = new window.Razorpay({
        key: orderData.key_id,
        amount: orderData.amount,
        currency: orderData.currency,
        name: 'Folio by Shru Inc.',
        description: spec.label,
        order_id: orderData.order_id,
        prefill: email ? { email: email } : {},
        theme: { color: '#141414' },
        handler: async function (response) {
          showStatus('Verifying payment signature...', false);
          try {
            var verifyResp = await fetch(apiBase + '/api/verify-payment', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                tier: tier
              })
            });
            var verifyData = await verifyResp.json();
            if (verifyResp.ok && verifyData.verified) {
              showStatus(
                'Payment verified! ' + spec.label + ' — Payment ID: ' + verifyData.payment_id + ' (Order: ' + verifyData.order_id + ').',
                false
              );
            } else {
              showStatus(verifyData.error || 'Payment signature verification failed.', true);
            }
          } catch (err) {
            showStatus('Verification request error: ' + (err && err.message ? err.message : err), true);
          }
        },
        modal: {
          ondismiss: function () {
            showStatus('Checkout closed before payment completed.', true);
          }
        }
      });

      rzp.on('payment.failed', function (evt) {
        var desc = evt && evt.error && evt.error.description ? evt.error.description : 'Payment failed.';
        showStatus('Payment failed: ' + desc, true);
      });

      rzp.open();
    } catch (err) {
      showStatus(
        'Could not reach Razorpay backend (/api/create-order). Deploy Vercel /api routes or run server/index.js locally.',
        true
      );
    } finally {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var tz = '';
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch (_) {}
    if (tz.indexOf('Calcutta') >= 0 || tz.indexOf('Kolkata') >= 0) {
      setCurrency('INR');
    } else if (navigator.language && navigator.language.toLowerCase().indexOf('-in') >= 0) {
      setCurrency('INR');
    } else if (tz) {
      setCurrency('USD');
    }

    var currencyBtns = document.querySelectorAll('.currency-btn');
    for (var j = 0; j < currencyBtns.length; j++) {
      (function (cBtn) {
        cBtn.addEventListener('click', function () {
          setCurrency(cBtn.getAttribute('data-currency'));
        });
      })(currencyBtns[j]);
    }

    var buttons = document.querySelectorAll('.plan-pay-btn');
    for (var i = 0; i < buttons.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          startCheckout(btn);
        });
      })(buttons[i]);
    }
  });
})();
