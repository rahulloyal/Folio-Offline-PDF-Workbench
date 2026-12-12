(function () {
  function resolveApiBase() {
    if (typeof window.FOLIO_PAYMENT_API_BASE === 'string' && window.FOLIO_PAYMENT_API_BASE.trim()) {
      return window.FOLIO_PAYMENT_API_BASE.trim().replace(/\/+$/, '');
    }
    var host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      if (window.location.port === '3000') {
        return '';
      }
      return 'http://localhost:3000';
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

  async function startCheckout(btn) {
    var apiBase = resolveApiBase();
    var tier = btn.getAttribute('data-tier') || 'monthly';
    var amount = Number(btn.getAttribute('data-amount') || '24900');
    var currency = btn.getAttribute('data-currency') || 'INR';
    var label = btn.getAttribute('data-label') || 'Folio Plan';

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
          amount: amount,
          currency: currency,
          tier: tier,
          receipt: 'folio_web_' + tier + '_' + Date.now()
        })
      });

      var orderData = {};
      try {
        orderData = await orderResp.json();
      } catch (_) {}

      if (!orderResp.ok || !orderData.order_id || !orderData.key_id) {
        var msg = orderData.error ||
          'Backend server (/api/create-order) not connected on this static host. Start the Folio Razorpay server or configure serverless /api routes.';
        showStatus(msg, true);
        return;
      }

      var rzp = new window.Razorpay({
        key: orderData.key_id,
        amount: orderData.amount,
        currency: orderData.currency,
        name: 'Folio by Shru Inc.',
        description: label,
        order_id: orderData.order_id,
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
                'Payment verified! ' + label + ' — Payment ID: ' + verifyData.payment_id + ' (Order: ' + verifyData.order_id + ').',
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
        'Could not reach Razorpay backend (/api/create-order). Make sure server/index.js is running or serverless routes are deployed.',
        true
      );
    } finally {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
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
