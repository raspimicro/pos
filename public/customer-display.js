
const display = document.getElementById("customer-display");
const cashier = display.dataset.cashier;

const cartView = document.getElementById("customer-cart-view");
const ordersView = document.getElementById("customer-orders-view");
const cartItemsContainer = document.getElementById("customer-cart-items");
const cartTotalElement = document.getElementById("customer-cart-total");
const ordersContainer = document.getElementById("customer-orders");

function formatPrice(cents) {
  return (cents / 100).toLocaleString("de-DE", {
    style: "currency",
    currency: "EUR"
  });
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function renderCart(items) {
  cartItemsContainer.innerHTML = "";

  let total = 0;

  items.forEach(item => {
    const lineTotal = item.lineTotalCents;
    total += lineTotal;

    const row = document.createElement("div");
    row.className = "customer-cart-item";

    row.innerHTML = `
      <div class="customer-item-info">
        <strong>${escapeHTML(item.name)}</strong>
        <span>${item.quantity} × ${formatPrice(item.unitPriceCents)}</span>
      </div>
      <strong>${formatPrice(lineTotal)}</strong>
    `;

    cartItemsContainer.appendChild(row);
  });

  cartTotalElement.textContent = formatPrice(total);
}

function renderOrders(orders) {
  ordersContainer.innerHTML = "";

  const activeOrders = orders.filter(order =>
    ["pending", "in_progress", "ready"].includes(order.productionStatus)
  );

  if (activeOrders.length === 0) {
    ordersContainer.innerHTML = `
      <div class="customer-empty">
        No orders are currently being prepared.
      </div>
    `;
    return;
  }

  activeOrders.sort((a, b) => a.orderNumber - b.orderNumber);

  activeOrders.forEach(order => {
    const isReady = order.productionStatus === "ready";
    const isPreparing = order.productionStatus === "in_progress";

    const card = document.createElement("article");
    card.className = `customer-order ${isReady ? "is-ready" : ""}`;

    let statusText = "Waiting";
    if (isPreparing) statusText = "In preparation";
    if (isReady) statusText = "Ready for collection";

    card.innerHTML = `
      <div class="customer-order-number">
        <span>Order</span>
        <strong>${escapeHTML(order.orderNumber)}</strong>
      </div>

      <div class="customer-order-details">
        <div class="customer-order-status">${statusText}</div>
        <div class="customer-order-items">
          ${order.items.map(item => `
            <div>
              ${item.quantity} × ${escapeHTML(item.name)}
            </div>
          `).join("")}
        </div>
      </div>
    `;

    ordersContainer.appendChild(card);
  });
}

async function refreshDisplay() {
  try {
    const response = await fetch(
      `/api/customer-display?cashier=${encodeURIComponent(cashier)}`,
      {
        credentials: "same-origin",
        cache: "no-store"
      }
    );

    if (!response.ok) {
      throw new Error("Could not load customer display.");
    }

    const data = await response.json();

    if (data.cart && data.cart.length > 0) {
      cartView.classList.remove("hidden");
      ordersView.classList.add("hidden");

      renderCart(data.cart);
    } else {
      cartView.classList.add("hidden");
      ordersView.classList.remove("hidden");

      renderOrders(data.orders || []);
    }
  } catch (error) {
    console.error("Customer display error:", error);
  }
}

refreshDisplay();
setInterval(refreshDisplay, 1000);
