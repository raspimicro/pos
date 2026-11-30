
const app = document.getElementById("app");

const loginAccounts = [
  { username: "cash1", name: "Cash 1", role: "cashier" },
  { username: "cash2", name: "Cash 2", role: "cashier" },
  { username: "admin", name: "Admin", role: "admin" },
  { username: "production", name: "Production", role: "production" }
];

let currentUser = null;
let selectedUser = null;
let pin = "";
let cart = [];
let products = [];

let productionRefreshTimer = null;
let productionRequestRunning = false;
let customerCartPublishTimer = null;
let customerCartSyncQueue = Promise.resolve();

const euro = value =>
  new Intl.NumberFormat("de-DE", {
    style: "currency",
    currency: "EUR"
  }).format(value);

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}


// --------------------------------------------------
// CUSTOMER DISPLAY SYNCHRONIZATION
// --------------------------------------------------

function queueCustomerCartUpdate(items) {
  if (!currentUser || currentUser.role !== "cashier") {
    return Promise.resolve();
  }

  customerCartSyncQueue = customerCartSyncQueue
    .catch(() => {})
    .then(async () => {
      const response = await fetch("/api/customer-cart", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        credentials: "include",
        body: JSON.stringify({ items })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Customer display update failed.");
      }
    });

  return customerCartSyncQueue.catch(error => {
    console.error("Customer display synchronization failed:", error);
  });
}


function publishCustomerCart() {
  if (!currentUser || currentUser.role !== "cashier") return;

  if (customerCartPublishTimer) {
    clearTimeout(customerCartPublishTimer);
  }

  const items = cart.map(item => ({
    productId: item.id,
    quantity: item.quantity
  }));

  customerCartPublishTimer = setTimeout(() => {
    customerCartPublishTimer = null;
    queueCustomerCartUpdate(items);
  }, 150);
}


function publishCustomerCartImmediately(items) {
  if (customerCartPublishTimer) {
    clearTimeout(customerCartPublishTimer);
    customerCartPublishTimer = null;
  }

  return queueCustomerCartUpdate(items);
}


// --------------------------------------------------
// LOGIN
// --------------------------------------------------

function renderLogin() {
  currentUser = null;
  selectedUser = null;
  pin = "";

  app.innerHTML = `
    <section class="login-page">
      <div class="login-card">
        <div class="brand-icon">🎄</div>
        <h1>Christmas POS</h1>
        <p class="subtitle">Welcome to the Christmas Market</p>

        <h2>Select your account</h2>

        <div class="user-buttons">
          ${loginAccounts.map(user => `
            <button class="user-button"
              data-user="${user.name}">
              <span>${
                user.role === "admin"
                  ? "🛡️"
                  : user.role === "production"
                    ? "👨‍🍳"
                    : "👤"
              }</span>
              ${user.name}
            </button>
          `).join("")}
        </div>

        <div id="pin-section" class="pin-section hidden">
          <h2 id="pin-title">Enter PIN</h2>

          <div class="pin-display" id="pin-display">
            Enter your PIN
          </div>

          <div class="keypad">
            ${[1,2,3,4,5,6,7,8,9].map(number => `
              <button class="key" data-key="${number}">
                ${number}
              </button>
            `).join("")}

            <button class="key secondary" data-key="clear">C</button>
            <button class="key" data-key="0">0</button>
            <button class="key secondary" data-key="delete">⌫</button>
          </div>

          <button class="primary-button" id="login-button">
            Login
          </button>

          <p id="login-error" class="error-message"></p>
        </div>

        <p class="login-footer">Christmas POS · Version 0.1.0</p>
      </div>
    </section>
  `;

  document.querySelectorAll(".user-button").forEach(button => {
    button.addEventListener("click", () => {
      selectedUser = loginAccounts.find(
        user => user.name === button.dataset.user
      );

      pin = "";

      document.querySelectorAll(".user-button").forEach(item =>
        item.classList.remove("selected")
      );

      button.classList.add("selected");

      document.getElementById("pin-section")
        .classList.remove("hidden");

      document.getElementById("pin-title").textContent =
        `PIN for ${selectedUser.name}`;

      document.getElementById("login-error").textContent = "";

      updatePinDisplay();
    });
  });

  document.querySelectorAll(".key").forEach(button => {
    button.addEventListener("click", () => {
      const key = button.dataset.key;

      if (key === "clear") {
        pin = "";
      } else if (key === "delete") {
        pin = pin.slice(0, -1);
      } else if (pin.length < 4) {
        pin += key;
      }

      updatePinDisplay();
    });
  });

  document.getElementById("login-button")
    .addEventListener("click", login);
}


function updatePinDisplay() {
  const display = document.getElementById("pin-display");

  if (display) {
    display.textContent = pin
      ? "● ".repeat(pin.length)
      : "Enter your PIN";
  }
}


async function login() {
  if (!selectedUser || pin.length !== 4) return;

  const loginButton = document.getElementById("login-button");
  const errorElement = document.getElementById("login-error");

  loginButton.disabled = true;
  errorElement.textContent = "Checking PIN...";

  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      credentials: "same-origin",
      body: JSON.stringify({
        username: selectedUser.username,
        pin
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Login failed.");
    }

    currentUser = {
      id: data.user.id,
      username: data.user.username,
      name: data.user.displayName,
      role: data.user.role
    };

    pin = "";
    cart = [];

    if (currentUser.role === "admin") {
      renderAdmin();
    } else if (currentUser.role === "production") {
      renderProduction();
    } else {
      renderPOS();
    }

  } catch (error) {
    errorElement.textContent = error.message;
    pin = "";
    updatePinDisplay();

  } finally {
    const button = document.getElementById("login-button");

    if (button) {
      button.disabled = false;
    }
  }
}


// --------------------------------------------------
// SESSION RESTORATION AND LOGOUT
// --------------------------------------------------

async function restoreSession() {
  try {
    const response = await fetch("/api/me", {
      credentials: "same-origin"
    });

    if (!response.ok) {
      renderLogin();
      return;
    }

    const data = await response.json();

    if (!data.authenticated || !data.user) {
      renderLogin();
      return;
    }

    currentUser = {
      id: data.user.id,
      username: data.user.username,
      name: data.user.displayName,
      role: data.user.role
    };

    cart = [];

    if (currentUser.role === "admin") {
      renderAdmin();
    } else if (currentUser.role === "production") {
      renderProduction();
    } else {
      renderPOS();
    }

  } catch (error) {
    console.error("Session check failed:", error);
    renderLogin();
  }
}


async function logout() {
    await publishCustomerCartImmediately([]);
    if (productionRefreshTimer) {
    clearInterval(productionRefreshTimer);
    productionRefreshTimer = null;
  }

  productionRequestRunning = false;
  try {
    await fetch("/api/logout", {
      method: "POST",
      credentials: "same-origin"
    });

  } catch (error) {
    console.error("Logout request failed:", error);
  }

  currentUser = null;
  selectedUser = null;
  pin = "";
  cart = [];
  products = [];

  renderLogin();
}


// --------------------------------------------------
// PRODUCT LOADING FROM D1
// --------------------------------------------------

async function loadProducts() {
  const response = await fetch("/api/products", {
    credentials: "same-origin"
  });

  if (!response.ok) {
    throw new Error("Could not load products.");
  }

  const data = await response.json();

  const productIcons = {
    "Waffle": "🧇",
    "Crêpe": "🥞",
    "Hot Chocolate": "☕",
    "Tea": "🍵",
    "Coffee": "☕",
    "Water": "💧"
  };

  return data.products.map(product => ({
    ...product,
    price: product.priceCents / 100,
    emoji: productIcons[product.name] || "🛍️"
  }));
}


// --------------------------------------------------
// CASHIER POS
// --------------------------------------------------

async function renderPOS() {
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-brand">🎄 Christmas POS</div>

      <div class="topbar-right">
        <span>${escapeHTML(currentUser.name)}</span>

        <button class="logout-button" id="order-history">
          Order history
        </button>

        <button class="logout-button" id="logout">
          Logout
        </button>
      </div>
    </header>

    <main class="pos-layout">
      <section class="products-section">
        <div class="section-heading">
          <div>
            <h1>Products</h1>
            <p>Select products to add them to the order.</p>
          </div>
        </div>

        <div id="product-grid" class="product-grid">
          <p>Loading products...</p>
        </div>
      </section>

      <aside class="cart-section">
        <div class="cart-heading">
          <h2>Current order</h2>
          <span id="cart-count" class="cart-count">0</span>
        </div>

        <div id="cart-items" class="cart-items">
          <p class="empty-cart">No products selected yet.</p>
        </div>

        <div class="cart-bottom">
          <div class="total-row">
            <span>Total</span>
            <strong id="cart-total">0,00 €</strong>
          </div>

          <button class="primary-button checkout-button"
            id="checkout" disabled>
            Complete order
          </button>

          <button class="cancel-button" id="cancel-order">
            Clear current order
          </button>
        </div>
      </aside>
    </main>
  `;

  document.getElementById("logout")
    .addEventListener("click", logout);

  document.getElementById("order-history")
    .addEventListener("click", renderOrderHistory);

  document.getElementById("checkout")
    .addEventListener("click", checkout);

  document.getElementById("cancel-order").addEventListener("click", () => {
    if (cart.length === 0) return;

    if (confirm("Clear the current, unfinished order?")) {
      cart = [];
      updateCart();
    }
  });

  try {
    const loadedProducts = await loadProducts();

    if (!document.getElementById("product-grid")) return;

    products = loadedProducts;

    const grid = document.getElementById("product-grid");

    if (products.length === 0) {
      grid.innerHTML = "<p>No products available.</p>";
      return;
    }

    grid.innerHTML = products.map(product => `
      <button class="product-card" data-product="${product.id}">
        <span class="product-emoji">${product.emoji}</span>
        <strong>${escapeHTML(product.name)}</strong>
        <span class="product-price">${euro(product.price)}</span>
      </button>
    `).join("");

    grid.querySelectorAll(".product-card").forEach(button => {
      button.addEventListener("click", () => {
        addProduct(Number(button.dataset.product));
      });
    });

  } catch (error) {
    console.error("Product loading failed:", error);

    const grid = document.getElementById("product-grid");

    if (grid) {
      grid.innerHTML =
        '<p class="error-message">Could not load products. Please reload the page.</p>';
    }
  }

  updateCart();
}


// --------------------------------------------------
// SHOPPING CART
// --------------------------------------------------

function addProduct(id) {
  const product = products.find(item => item.id === id);
  const existing = cart.find(item => item.id === id);

  if (!product) return;

  if (existing) {
    existing.quantity++;
  } else {
    cart.push({
      ...product,
      quantity: 1
    });
  }

  updateCart();
}


function updateCart() {
  const container = document.getElementById("cart-items");

  if (!container) return;
    publishCustomerCart();

  const count = cart.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  const total = cart.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  document.getElementById("cart-count").textContent = count;
  document.getElementById("cart-total").textContent = euro(total);
  document.getElementById("checkout").disabled = cart.length === 0;

  if (cart.length === 0) {
    container.innerHTML =
      '<p class="empty-cart">No products selected yet.</p>';
    return;
  }

  container.innerHTML = cart.map(item => `
    <div class="cart-item">
      <div class="cart-item-info">
        <strong>${item.emoji} ${escapeHTML(item.name)}</strong>
        <span>${euro(item.price)} each</span>
      </div>

      <div class="quantity-controls">
        <button data-action="minus" data-id="${item.id}">−</button>
        <strong>${item.quantity}</strong>
        <button data-action="plus" data-id="${item.id}">+</button>
      </div>

      <strong>${euro(item.price * item.quantity)}</strong>
    </div>
  `).join("");

  container.querySelectorAll("[data-action]").forEach(button => {
    button.addEventListener("click", () => {
      const item = cart.find(
        product => product.id === Number(button.dataset.id)
      );

      if (!item) return;

      if (button.dataset.action === "plus") {
        item.quantity++;

      } else {
        item.quantity--;

        if (item.quantity <= 0) {
          cart = cart.filter(product => product.id !== item.id);
        }
      }

      updateCart();
    });
  });
}


// --------------------------------------------------
// CHECKOUT
// --------------------------------------------------


async function checkout() {
  if (cart.length === 0) return;

  const checkoutButton = document.getElementById("checkout");

  if (!checkoutButton || checkoutButton.disabled) return;

  checkoutButton.disabled = true;
  checkoutButton.textContent = "Creating order...";

  // Preserve the cart for the receipt before clearing it.
  const completedItems = cart.map(item => ({ ...item }));

  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      credentials: "same-origin",
      body: JSON.stringify({
        items: completedItems.map(item => ({
          productId: item.id,
          quantity: item.quantity
        }))
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not create order.");
    }

    const order = data.order;

    // Load receipt settings. If loading fails, keep manual printing available.
    let receiptSettings = {
      headerText: "Christmas POS",
      footerText: "Thank you for your order!",
      autoPrint: false
    };

    try {
      const settingsResponse = await fetch("/api/receipt-settings", {
        credentials: "same-origin"
      });

      const settingsData = await settingsResponse.json();

      if (settingsResponse.ok && settingsData.settings) {
        receiptSettings = settingsData.settings;
      }
    } catch (error) {
      console.error("Could not load receipt settings:", error);
    }

    const receiptDate = new Date().toLocaleString("de-DE");

    const receiptItems = completedItems.map(item => `
      <div class="receipt-item">
        <div class="receipt-item-name">
          ${escapeHTML(item.name)}
        </div>
        <div class="receipt-item-details">
          <span>${item.quantity} × ${euro(item.price)}</span>
          <span>${euro(item.price * item.quantity)}</span>
        </div>
      </div>
    `).join("");

    const receiptHTML = `
      <style>
        #print-receipt {
          display: none;
          font-family: monospace;
          color: black;
          background: white;
          width: 72mm;
          box-sizing: border-box;
          padding: 3mm;
          font-size: 12px;
        }

        #print-receipt .receipt-center {
          text-align: center;
        }

        #print-receipt .receipt-header,
        #print-receipt .receipt-footer {
          white-space: pre-wrap;
          text-align: center;
        }

        #print-receipt .receipt-number {
          font-size: 32px;
          font-weight: bold;
          margin: 12px 0;
        }

        #print-receipt .receipt-divider {
          border-top: 1px dashed black;
          margin: 10px 0;
        }

        #print-receipt .receipt-item {
          margin: 8px 0;
        }

        #print-receipt .receipt-item-details {
          display: flex;
          justify-content: space-between;
          gap: 8px;
        }

        #print-receipt .receipt-total {
          display: flex;
          justify-content: space-between;
          font-size: 16px;
          font-weight: bold;
        }

        @media print {
          @page {
            size: 80mm auto;
            margin: 0;
          }

          body * {
            visibility: hidden !important;
          }

          #print-receipt,
          #print-receipt * {
            visibility: visible !important;
          }

          #print-receipt {
            display: block !important;
            position: absolute;
            left: 0;
            top: 0;
            width: 80mm;
            padding: 4mm;
          }

          .no-print {
            display: none !important;
          }
        }
      </style>

      <div id="print-receipt">
        <div class="receipt-header">
          ${escapeHTML(receiptSettings.headerText || "")}
        </div>

        <div class="receipt-divider"></div>

        <div class="receipt-center">ORDER NUMBER</div>
        <div class="receipt-center receipt-number">
          ${String(order.orderNumber).padStart(3, "0")}
        </div>

        <div>${escapeHTML(receiptDate)}</div>

        <div class="receipt-divider"></div>

        ${receiptItems}

        <div class="receipt-divider"></div>

        <div class="receipt-total">
          <span>TOTAL</span>
          <span>${euro(order.totalCents / 100)}</span>
        </div>

        <div class="receipt-divider"></div>

        <div class="receipt-footer">
          ${escapeHTML(receiptSettings.footerText || "")}
        </div>
      </div>
    `;

    cart = [];

    await publishCustomerCartImmediately([]);

    app.innerHTML = `
      ${receiptHTML}

      <header class="topbar no-print">
        <div class="topbar-brand">🎄 Christmas POS</div>

        <div class="topbar-right">
          <span>${escapeHTML(currentUser.name)}</span>

          <button class="logout-button" id="order-history">
            Order history
          </button>

          <button class="logout-button" id="logout">
            Logout
          </button>
        </div>
      </header>

      <main class="admin-page no-print">
        <section class="login-card" style="max-width: 480px; margin: 60px auto; text-align: center;">
          <div class="brand-icon">✅</div>
          <h1>Order successful!</h1>
          <p class="subtitle">Your order has been saved.</p>

          <p>Your queue number:</p>

          <div style="font-size: 72px; font-weight: bold; margin: 20px 0;">
            ${String(order.orderNumber).padStart(3, "0")}
          </div>

          <p>Total: <strong>${euro(order.totalCents / 100)}</strong></p>

          <button class="primary-button" id="print-receipt-button">
            Print receipt
          </button>

          <button class="primary-button" id="new-order" style="margin-top: 12px;">
            Create next order
          </button>
        </section>
      </main>
    `;

    document.getElementById("logout")
      .addEventListener("click", logout);

    document.getElementById("order-history")
      .addEventListener("click", renderOrderHistory);

    document.getElementById("new-order")
      .addEventListener("click", renderPOS);

    document.getElementById("print-receipt-button")
      .addEventListener("click", () => window.print());

    // Automatically open the print dialog when enabled by Admin.
    if (receiptSettings.autoPrint) {
      setTimeout(() => window.print(), 500);
    }

  } catch (error) {
    console.error("Checkout failed:", error);

    alert(error.message || "Could not create order.");

    const button = document.getElementById("checkout");

    if (button) {
      button.disabled = false;
      button.textContent = "Complete order";
    }
  }
}

// --------------------------------------------------
// ORDER HISTORY
// --------------------------------------------------

async function renderOrderHistory() {
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-brand">🎄 Christmas POS</div>

      <div class="topbar-right">
        <span>${escapeHTML(currentUser.name)}</span>

        <button class="logout-button" id="back-to-pos">
          Back to POS
        </button>

        <button class="logout-button" id="logout">
          Logout
        </button>
      </div>
    </header>

    <main class="admin-page">
      <h1>Order history</h1>
      <p>Review your previous orders and their status.</p>

      <div id="order-history-content">
        <p>Loading orders...</p>
      </div>
    </main>
  `;

  document.getElementById("back-to-pos")
    .addEventListener("click", renderPOS);

  document.getElementById("logout")
    .addEventListener("click", logout);

  const container = document.getElementById("order-history-content");

  try {
    const response = await fetch("/api/orders", {
      credentials: "same-origin"
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not load orders.");
    }

    if (!document.getElementById("order-history-content")) return;

    if (data.orders.length === 0) {
      container.innerHTML = "<p>No orders found.</p>";
      return;
    }

    const statusLabels = {
      open: "Open",
      completed: "Completed",
      cancelled: "Cancelled"
    };

    const productionLabels = {
      pending: "Pending",
      in_progress: "In preparation",
      ready: "Ready"
    };

    container.innerHTML = data.orders.map(order => {
      const date = new Date(order.createdAt * 1000)
        .toLocaleString("de-DE");

      const items = order.items.map(item => `
        <div class="cart-item">
          <span>
            ${item.quantity} × ${escapeHTML(item.name)}
          </span>

          <strong>${euro(item.lineTotalCents / 100)}</strong>
        </div>
      `).join("");

      return `
        <section class="admin-card" style="margin-bottom: 16px;">
          <div class="cart-heading">
            <h2>Order #${String(order.orderNumber).padStart(3, "0")}</h2>
            <strong>${euro(order.totalCents / 100)}</strong>
          </div>

          <p>${escapeHTML(date)}</p>

          ${currentUser.role === "admin" ? `
            <p>Cashier: ${escapeHTML(order.cashierName || "")}</p>
          ` : ""}

          <p>
            Status:
            <strong>${statusLabels[order.status] || escapeHTML(order.status)}</strong>
          </p>

          <p>
            Production:
            <strong>${productionLabels[order.productionStatus] || escapeHTML(order.productionStatus)}</strong>
          </p>

          <div>${items}</div>

          ${order.status === "cancelled" ? `
            <p class="error-message">This order was cancelled.</p>
          ` : ""}

          ${order.status === "open" ? `
            <button
              class="cancel-button"
              data-cancel-order="${order.id}">
              Cancel order
            </button>
          ` : ""}
        </section>
      `;
    }).join("");

    container.querySelectorAll("[data-cancel-order]")
      .forEach(button => {
        button.addEventListener("click", async () => {
          const orderId = Number(button.dataset.cancelOrder);

          if (!confirm("Are you sure you want to cancel this order?")) {
            return;
          }

          button.disabled = true;

          try {
            const response = await fetch("/api/orders", {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json"
              },
              credentials: "same-origin",
              body: JSON.stringify({
                orderId
              })
            });

            const result = await response.json();

            if (!response.ok) {
              throw new Error(result.error || "Cancellation failed.");
            }

            await renderOrderHistory();

          } catch (error) {
            alert(error.message);
            button.disabled = false;
          }
        });
      });

  } catch (error) {
    console.error("Order history failed:", error);

    if (container.isConnected) {
      container.innerHTML = `
        <p class="error-message">
          Could not load order history: ${escapeHTML(error.message)}
        </p>
      `;
    }
  }
}


// --------------------------------------------------
// PRODUCTION DISPLAY
// --------------------------------------------------


function renderProduction() {
  // Stop any previous refresh timer.
  if (productionRefreshTimer) {
    clearInterval(productionRefreshTimer);
    productionRefreshTimer = null;
  }

  productionRequestRunning = false;

  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-brand">🎄 Christmas POS</div>

      <div class="topbar-right">
        <span>👨‍🍳 Production</span>

        <button class="logout-button" id="logout">
          Logout
        </button>
      </div>
    </header>

    <main class="admin-page production-page">

      <div class="section-heading">
        <div>
          <h1>Production</h1>
          <p>Incoming orders and preparation overview.</p>
        </div>

        <span id="production-last-update">
          Connecting...
        </span>
      </div>

      <div id="production-error" class="error-message"></div>

      <div class="production-columns">

        <section class="production-column">
          <h2>🆕 Incoming</h2>
          <div id="production-pending">
            <p>Loading orders...</p>
          </div>
        </section>

        <section class="production-column">
          <h2>👨‍🍳 In preparation</h2>
          <div id="production-progress">
            <p>Loading orders...</p>
          </div>
        </section>

        <section class="production-column">
          <h2>✅ Ready for collection</h2>
          <div id="production-ready">
            <p>Loading orders...</p>
          </div>
        </section>

      </div>
    </main>
  `;

  document.getElementById("logout")
    .addEventListener("click", logout);

  loadProductionOrders();

  // Refresh automatically every second.
  productionRefreshTimer = setInterval(
    loadProductionOrders,
    1000
  );
}


// --------------------------------------------------
// LOAD PRODUCTION ORDERS
// --------------------------------------------------

async function loadProductionOrders() {
  if (productionRequestRunning) return;

  if (!document.getElementById("production-pending")) return;

  productionRequestRunning = true;

  try {
    const response = await fetch("/api/production-orders", {
      credentials: "same-origin",
      cache: "no-store"
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not load orders.");
    }

    if (!document.getElementById("production-pending")) return;

    const pending = data.orders.filter(
      order => order.productionStatus === "pending"
    );

    const inProgress = data.orders.filter(
      order => order.productionStatus === "in_progress"
    );

    const ready = data.orders.filter(
      order => order.productionStatus === "ready"
    );

    renderProductionColumn(
      "production-pending",
      pending,
      "No incoming orders.",
      "Start preparation",
      "in_progress"
    );

    renderProductionColumn(
      "production-progress",
      inProgress,
      "No orders in preparation.",
      "Mark as ready",
      "ready"
    );

    renderProductionColumn(
      "production-ready",
      ready,
      "No orders ready yet.",
      null,
      null
    );

    document.getElementById("production-last-update").textContent =
      "Updated: " + new Date().toLocaleTimeString("de-DE");

    document.getElementById("production-error").textContent = "";

  } catch (error) {
    console.error("Production loading failed:", error);

    const errorElement = document.getElementById("production-error");

    if (errorElement) {
      errorElement.textContent =
        "Connection error: " + error.message;
    }

  } finally {
    productionRequestRunning = false;
  }
}


// --------------------------------------------------
// RENDER PRODUCTION COLUMN
// --------------------------------------------------

function renderProductionColumn(
  containerId,
  orders,
  emptyMessage,
  buttonLabel,
  nextStatus
) {
  const container = document.getElementById(containerId);

  if (!container) return;

  if (orders.length === 0) {
    container.innerHTML = `
      <p class="empty-cart">${emptyMessage}</p>
    `;
    return;
  }

  container.innerHTML = orders.map(order => {
    const orderNumber = String(order.orderNumber).padStart(3, "0");

    const items = order.items.map(item => `
      <div class="production-item">
        <strong>${item.quantity} ×</strong>
        <span>${escapeHTML(item.name)}</span>
      </div>
    `).join("");

    const time = order.createdAt
      ? new Date(order.createdAt * 1000).toLocaleTimeString("de-DE", {
          hour: "2-digit",
          minute: "2-digit"
        })
      : "";

    return `
      <article class="admin-card production-order">

        <div class="production-order-heading">
          <span class="production-order-number">
            #${orderNumber}
          </span>

          ${time ? `<span class="production-order-time">${time}</span>` : ""}
        </div>

        <div class="production-items">
          ${items}
        </div>

        ${buttonLabel ? `
          <button
            class="primary-button production-action"
            data-production-order="${order.id}"
            data-production-status="${nextStatus}">
            ${buttonLabel}
          </button>
        ` : `
          <div class="production-ready-label">
            ✅ Ready for collection
          </div>
        `}

      </article>
    `;
  }).join("");

  container.querySelectorAll("[data-production-order]")
    .forEach(button => {
      button.addEventListener("click", () => {
        updateProductionStatus(
          Number(button.dataset.productionOrder),
          button.dataset.productionStatus,
          button
        );
      });
    });
}


// --------------------------------------------------
// UPDATE PRODUCTION STATUS
// --------------------------------------------------

async function updateProductionStatus(orderId, productionStatus, button) {
  if (button.disabled) return;

  button.disabled = true;
  button.textContent = "Updating...";

  try {
    const response = await fetch("/api/production-status", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json"
      },
      credentials: "same-origin",
      body: JSON.stringify({
        orderId,
        productionStatus
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not update order.");
    }

    await loadProductionOrders();

  } catch (error) {
    console.error("Production status update failed:", error);

    alert(error.message);

    button.disabled = false;
    button.textContent =
      productionStatus === "in_progress"
        ? "Start preparation"
        : "Mark as ready";
  }
}

// --------------------------------------------------
// ADMINISTRATION
// --------------------------------------------------


function renderAdmin() {
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-brand">🎄 Christmas POS</div>
      <div class="topbar-right">
        <span>🛡️ Administrator</span>
        <button class="logout-button" id="logout">Logout</button>
      </div>
    </header>

    <main class="admin-page">
      <h1>Administration</h1>
      <p>Welcome, ${escapeHTML(currentUser.name)}.</p>

      <div class="admin-grid">

        <div class="admin-card" id="admin-products">
          <span>🛍️</span>
          <h2>Products & prices</h2>
          <p>Manage products and their prices.</p>
          <strong>Manage products →</strong>
        </div>

        <div class="admin-card" id="admin-users">
          <span>👥</span>
          <h2>User accounts</h2>
          <p>Manage Cash 1, Cash 2, Admin and Production.</p>
          <strong>Manage accounts →</strong>
        </div>

        <div class="admin-card">
          <span>🖨️</span>
          <h2>Printer settings</h2>
          <p>Configure and test receipt printing.</p>
          <span class="coming-soon">Coming next</span>
        </div>

        <div class="admin-card" id="admin-receipt">
          <div class="admin-card-icon">🧾</div>
          <h2>Receipt design</h2>
          <p>Customize receipt header and footer</p>
          <span>Configure</span>
        </div>

        <div class="admin-card" id="admin-sales">
          <span>📊</span>
          <h2>Sales statistics</h2>
          <p>View sales and revenue reports.</p>
          <span>View statistics</span>
        </div>

        <div class="admin-card" id="admin-orders">
          <span>📋</span>
          <h2>Order history</h2>
          <p>View and manage orders.</p>
          <span>View orders</span>
        </div>

      </div>
    </main>
  `;

  document.getElementById("logout")
    .addEventListener("click", logout);

  document.getElementById("admin-products")
    .addEventListener("click", renderProductManagement);

  document.getElementById("admin-users")
  .addEventListener("click", renderUserManagement);

  document.getElementById("admin-receipt")
  .addEventListener("click", renderReceiptSettings);

  document
  .getElementById("admin-sales")
  .addEventListener("click", renderSalesStats);

  document
  .getElementById("admin-orders")
  .addEventListener("click", renderOrderHistory);
}


// --------------------------------------------------
// PRODUCT MANAGEMENT
// --------------------------------------------------

async function renderProductManagement() {
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-brand">🎄 Christmas POS</div>
      <div class="topbar-right">
        <span>🛡️ Administrator</span>
        <button class="logout-button" id="logout">Logout</button>
      </div>
    </header>

    <main class="admin-page">
      <button class="secondary-button" id="back-admin">
        ← Back to administration
      </button>

      <h1>Products & prices</h1>
      <p>Add, edit, activate or deactivate products.</p>

      <section class="admin-card" style="margin-bottom: 24px;">
        <h2 id="product-form-title">Add new product</h2>

        <form id="product-form">
          <input type="hidden" id="product-id">

          <label for="product-name">Product name</label>
          <input
            id="product-name"
            type="text"
            maxlength="100"
            placeholder="e.g. Gingerbread"
            required
          >

          <label for="product-description">Description (optional)</label>
          <input
            id="product-description"
            type="text"
            maxlength="500"
            placeholder="Product description"
          >

          <label for="product-price">Price (€)</label>
          <input
            id="product-price"
            type="number"
            min="0"
            max="100000"
            step="0.01"
            placeholder="3.50"
            required
          >

          <div style="display:flex; gap:10px; margin-top:16px;">
            <button type="submit" class="primary-button" id="product-save">
              Add product
            </button>
            <button type="button" class="secondary-button hidden" id="product-cancel">
              Cancel editing
            </button>
          </div>
        </form>

        <p id="product-message" role="status"></p>
      </section>

      <h2>Existing products</h2>
      <div id="admin-product-list">
        Loading products...
      </div>
    </main>
  `;

  document.getElementById("logout")
    .addEventListener("click", logout);

  document.getElementById("back-admin")
    .addEventListener("click", renderAdmin);

  document.getElementById("product-form")
    .addEventListener("submit", saveAdminProduct);

  document.getElementById("product-cancel")
    .addEventListener("click", resetProductForm);

  await loadAdminProducts();
}


// --------------------------------------------------
// LOAD PRODUCTS
// --------------------------------------------------

async function loadAdminProducts() {
  const container = document.getElementById("admin-product-list");

  try {
    const response = await fetch("/api/products", {
      credentials: "same-origin"
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not load products.");
    }

    if (!data.products.length) {
      container.innerHTML = "<p>No products found.</p>";
      return;
    }

    container.innerHTML = data.products.map(product => `
      <div class="admin-card" style="margin-bottom:12px; opacity:${product.isActive ? "1" : "0.55"};">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:16px; flex-wrap:wrap;">
          <div>
            <h2>${escapeHTML(product.name)}</h2>
            <p>${escapeHTML(product.description || "")}</p>
            <strong>${formatAdminPrice(product.priceCents)}</strong>
            <p>${product.isActive ? "Active" : "Inactive"}</p>
          </div>

          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button
              class="secondary-button"
              data-edit-product="${product.id}"
            >Edit</button>

            <button
              class="secondary-button"
              data-toggle-product="${product.id}"
            >${product.isActive ? "Deactivate" : "Reactivate"}</button>
          </div>
        </div>
      </div>
    `).join("");

    container.querySelectorAll("[data-edit-product]")
      .forEach(button => {
        button.addEventListener("click", () => {
          const product = data.products.find(
            item => item.id === Number(button.dataset.editProduct)
          );

          if (product) editAdminProduct(product);
        });
      });

    container.querySelectorAll("[data-toggle-product]")
      .forEach(button => {
        button.addEventListener("click", async () => {
          const product = data.products.find(
            item => item.id === Number(button.dataset.toggleProduct)
          );

          if (product) await toggleAdminProduct(product);
        });
      });

  } catch (error) {
    console.error(error);
    container.innerHTML = `<p>Could not load products: ${escapeHTML(error.message)}</p>`;
  }
}


// --------------------------------------------------
// PRICE FORMATTING
// --------------------------------------------------

function formatAdminPrice(cents) {
  return (cents / 100).toLocaleString("de-DE", {
    style: "currency",
    currency: "EUR"
  });
}


// --------------------------------------------------
// ADD / EDIT PRODUCT
// --------------------------------------------------

function editAdminProduct(product) {
  document.getElementById("product-id").value = product.id;
  document.getElementById("product-name").value = product.name;
  document.getElementById("product-description").value = product.description || "";
  document.getElementById("product-price").value =
    (product.priceCents / 100).toFixed(2);

  document.getElementById("product-form-title").textContent = "Edit product";
  document.getElementById("product-save").textContent = "Save changes";
  document.getElementById("product-cancel").classList.remove("hidden");

  document.getElementById("product-name").focus();
}


function resetProductForm() {
  document.getElementById("product-form").reset();
  document.getElementById("product-id").value = "";

  document.getElementById("product-form-title").textContent = "Add new product";
  document.getElementById("product-save").textContent = "Add product";
  document.getElementById("product-cancel").classList.add("hidden");
}


async function saveAdminProduct(event) {
  event.preventDefault();

  const id = document.getElementById("product-id").value;

  const product = {
    name: document.getElementById("product-name").value.trim(),
    description: document.getElementById("product-description").value.trim(),
    priceCents: Math.round(
      Number(document.getElementById("product-price").value) * 100
    )
  };

  if (
    !Number.isSafeInteger(product.priceCents) ||
    product.priceCents < 0
  ) {
    return;
  }

  const message = document.getElementById("product-message");
  const saveButton = document.getElementById("product-save");

  saveButton.disabled = true;
  message.textContent = "Saving...";

  try {
    const response = await fetch("/api/products", {
      method: id ? "PATCH" : "POST",
      headers: {
        "Content-Type": "application/json"
      },
      credentials: "same-origin",
      body: JSON.stringify(
        id ? { ...product, id: Number(id) } : product
      )
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not save product.");
    }

    resetProductForm();
    message.textContent = "Product saved successfully.";

    await loadAdminProducts();

  } catch (error) {
    message.textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
}


// --------------------------------------------------
// ACTIVATE / DEACTIVATE PRODUCT
// --------------------------------------------------

async function toggleAdminProduct(product) {
  const action = product.isActive ? "deactivate" : "reactivate";

  if (!confirm(`Are you sure you want to ${action} "${product.name}"?`)) {
    return;
  }

  try {
    const response = await fetch("/api/products", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json"
      },
      credentials: "same-origin",
      body: JSON.stringify({
        id: product.id,
        name: product.name,
        description: product.description || "",
        priceCents: product.priceCents,
        isActive: !product.isActive
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not update product.");
    }

    await loadAdminProducts();

  } catch (error) {
    alert(error.message);
  }
}


async function renderUserManagement() {
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-brand">🎄 Christmas POS</div>
      <div class="topbar-right">
        <span>🛡️ Administrator</span>
        <button class="logout-button" id="logout">Logout</button>
      </div>
    </header>

    <main class="admin-page">
      <button class="secondary-button" id="back-admin">
        ← Back to administration
      </button>

      <h1>User accounts</h1>
      <p>Manage account names, access and PINs.</p>

      <div id="admin-user-list">Loading accounts...</div>
    </main>
  `;

  document.getElementById("logout")
    .addEventListener("click", logout);

  document.getElementById("back-admin")
    .addEventListener("click", renderAdmin);

  await loadAdminUsers();
}


async function loadAdminUsers() {
  const container = document.getElementById("admin-user-list");

  try {
    const response = await fetch("/api/users", {
      credentials: "same-origin"
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not load accounts.");
    }

    container.innerHTML = data.users.map(user => `
      <div class="admin-card" style="margin-bottom:14px; opacity:${user.isActive ? "1" : "0.55"};">
        <h2>${escapeHTML(user.displayName)}</h2>

        <p>Username: <strong>${escapeHTML(user.username)}</strong></p>
        <p>Role: ${escapeHTML(user.role)}</p>
        <p>Status: ${user.isActive ? "Active" : "Inactive"}</p>

        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="secondary-button" data-edit-user="${user.id}">
            Edit name
          </button>

          <button class="secondary-button" data-reset-pin="${user.id}">
            Reset PIN
          </button>

          <button class="secondary-button" data-toggle-user="${user.id}">
            ${user.isActive ? "Deactivate" : "Reactivate"}
          </button>
        </div>
      </div>
    `).join("");

    container.querySelectorAll("[data-edit-user]")
      .forEach(button => {
        button.addEventListener("click", async () => {
          const user = data.users.find(
            item => item.id === Number(button.dataset.editUser)
          );

          if (!user) return;

          const displayName = prompt(
            "Enter the new display name:",
            user.displayName
          );

          if (displayName === null) return;

          await updateAdminUser(user, {
            displayName: displayName.trim()
          });
        });
      });

    container.querySelectorAll("[data-reset-pin]")
      .forEach(button => {
        button.addEventListener("click", async () => {
          const id = Number(button.dataset.resetPin);

          const pin = prompt("Enter the new four-digit PIN:");

          if (pin === null) return;

          if (!/^\d{4}$/.test(pin)) {
            alert("The PIN must contain exactly four digits.");
            return;
          }

          await resetAdminUserPin(id, pin);
        });
      });

    container.querySelectorAll("[data-toggle-user]")
      .forEach(button => {
        button.addEventListener("click", async () => {
          const user = data.users.find(
            item => item.id === Number(button.dataset.toggleUser)
          );

          if (!user) return;

          if (user.id === currentUser.id && user.isActive) {
            alert("You cannot deactivate your own account.");
            return;
          }

          const action = user.isActive ? "deactivate" : "reactivate";

          if (!confirm(`Are you sure you want to ${action} ${user.displayName}?`)) {
            return;
          }

          await updateAdminUser(user, {
            displayName: user.displayName,
            isActive: !user.isActive
          });
        });
      });

  } catch (error) {
    console.error(error);
    container.innerHTML = `<p>${escapeHTML(error.message)}</p>`;
  }
}


async function updateAdminUser(user, changes) {
  try {
    const response = await fetch("/api/users", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json"
      },
      credentials: "same-origin",
      body: JSON.stringify({
        id: user.id,
        displayName: changes.displayName,
        isActive: changes.isActive ?? user.isActive
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not update account.");
    }

    await loadAdminUsers();

  } catch (error) {
    alert(error.message);
  }
}


async function resetAdminUserPin(id, pin) {
  try {
    const response = await fetch("/api/users", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      credentials: "same-origin",
      body: JSON.stringify({ id, pin })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not reset PIN.");
    }

    alert("PIN successfully reset. The user must log in again.");

    await loadAdminUsers();

  } catch (error) {
    alert(error.message);
  }
}


// --------------------------------------------------
// APPLICATION START
// --------------------------------------------------

restoreSession();



async function renderReceiptSettings() {
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-brand">🎄 Christmas POS</div>
      <div class="topbar-right">
        <span>🛡️ Administrator</span>
        <button class="logout-button" id="logout">Logout</button>
      </div>
    </header>

    <main class="admin-page">
      <h1>Receipt design</h1>
      <p>Customize the text printed on every customer receipt.</p>

      <div class="admin-card" style="max-width: 650px; cursor: default;">
        <div style="margin-bottom: 20px;">
          <label for="receipt-header"><strong>Receipt header</strong></label>
          <p>For example, your Christmas market or organization name.</p>
          <textarea id="receipt-header" rows="4" maxlength="500"
            style="width: 100%; box-sizing: border-box; padding: 12px; margin-top: 8px; font: inherit;"
            placeholder="Christmas Market"></textarea>
        </div>

        <div style="margin-bottom: 20px;">
          <label for="receipt-footer"><strong>Receipt footer</strong></label>
          <p>For example, a thank-you message.</p>
          <textarea id="receipt-footer" rows="4" maxlength="500"
            style="width: 100%; box-sizing: border-box; padding: 12px; margin-top: 8px; font: inherit;"
            placeholder="Thank you for your order!"></textarea>
        </div>

        <div style="margin-bottom: 24px;">
          <label style="display: flex; align-items: center; gap: 10px; cursor: pointer;">
            <input type="checkbox" id="receipt-auto-print"
              style="width: 18px; height: 18px;" checked>
            <strong>Print receipts automatically after checkout</strong>
          </label>
          <p style="margin-top: 6px;">
            When disabled, the cashier can print receipts manually.
          </p>
        </div>

        <p id="receipt-message" aria-live="polite"></p>

        <div style="display: flex; gap: 10px; flex-wrap: wrap;">
          <button id="receipt-back" type="button"
            style="background:#173d32;color:white;padding:12px 22px;border:0;border-radius:6px;cursor:pointer;">
            ← Back
          </button>

          <button id="receipt-save" type="button"
            style="background:#c5a15a;color:#173d32;padding:12px 22px;border:0;border-radius:6px;cursor:pointer;font-weight:bold;">
            Save settings
          </button>

          <button id="receipt-test" type="button"
            style="background:#245846;color:white;padding:12px 22px;border:0;border-radius:6px;cursor:pointer;">
            Test print
          </button>
        </div>
      </div>
    </main>
  `;

  document.getElementById("logout").addEventListener("click", logout);
  document.getElementById("receipt-back").addEventListener("click", renderAdmin);

  const headerField = document.getElementById("receipt-header");
  const footerField = document.getElementById("receipt-footer");
  const autoPrintField = document.getElementById("receipt-auto-print");
  const message = document.getElementById("receipt-message");

  try {
    const response = await fetch("/api/receipt-settings", {
      credentials: "same-origin"
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not load receipt settings.");
    }

    headerField.value = data.settings.headerText;
    footerField.value = data.settings.footerText;
    autoPrintField.checked = data.settings.autoPrint;
  } catch (error) {
    message.textContent = error.message;
  }

  document.getElementById("receipt-save").addEventListener("click", async () => {
    const saveButton = document.getElementById("receipt-save");

    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
    message.textContent = "";

    try {
      const response = await fetch("/api/receipt-settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json"
        },
        credentials: "same-origin",
        body: JSON.stringify({
          headerText: headerField.value,
          footerText: footerField.value,
          autoPrint: autoPrintField.checked
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not save receipt settings.");
      }

      message.textContent = "Settings saved successfully.";
    } catch (error) {
      message.textContent = error.message;
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = "Save settings";
    }
  });

  // Test printing without creating an actual order.
  document.getElementById("receipt-test").addEventListener("click", () => {
    const testWindow = window.open("", "_blank", "width=400,height=600");

    if (!testWindow) {
      message.textContent = "Please allow pop-ups to print the test receipt.";
      return;
    }

    const testDate = new Date().toLocaleString("de-DE");

    testWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Receipt test</title>
        <style>
          @page {
            size: 80mm auto;
            margin: 0;
          }

          body {
            width: 80mm;
            box-sizing: border-box;
            padding: 4mm;
            margin: 0;
            font-family: monospace;
            font-size: 12px;
            color: black;
          }

          .center { text-align: center; }

          .header, .footer {
            white-space: pre-wrap;
            text-align: center;
          }

          .number {
            font-size: 32px;
            font-weight: bold;
            margin: 12px 0;
          }

          .divider {
            border-top: 1px dashed black;
            margin: 10px 0;
          }

          .item { margin: 8px 0; }

          .details, .total {
            display: flex;
            justify-content: space-between;
            gap: 8px;
          }

          .total {
            font-size: 16px;
            font-weight: bold;
          }
        </style>
      </head>
      <body>
        <div class="header">${escapeHTML(headerField.value)}</div>
        <div class="divider"></div>

        <div class="center">TEST RECEIPT</div>
        <div class="center">ORDER NUMBER</div>
        <div class="center number">001</div>

        <div>${escapeHTML(testDate)}</div>
        <div class="divider"></div>

        <div class="item">
          <div>Waffle</div>
          <div class="details">
            <span>2 × ${euro(3.00)}</span>
            <span>${euro(6.00)}</span>
          </div>
        </div>

        <div class="item">
          <div>Hot Chocolate</div>
          <div class="details">
            <span>1 × ${euro(2.50)}</span>
            <span>${euro(2.50)}</span>
          </div>
        </div>

        <div class="divider"></div>

        <div class="total">
          <span>TOTAL</span>
          <span>${euro(8.50)}</span>
        </div>

        <div class="divider"></div>
        <div class="footer">${escapeHTML(footerField.value)}</div>
      </body>
      </html>
    `);

    testWindow.document.close();
    testWindow.focus();

    setTimeout(() => {
      testWindow.print();
    }, 300);

    message.textContent = "Test receipt opened for printing.";
  });
}



async function renderSalesStats() {
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-brand">🎄 Christmas POS</div>
      <div class="topbar-right">
        <span>🛡️ Administrator</span>
        <button class="logout-button" id="logout">Logout</button>
      </div>
    </header>

    <main class="admin-page">
      <h1>Sales statistics</h1>
      <p>Overview of completed sales and revenue.</p>

      <div class="admin-grid">
        <div class="admin-card">
          <h2>Total revenue</h2>
          <div id="stats-revenue">Loading...</div>
        </div>

        <div class="admin-card">
          <h2>Completed orders</h2>
          <div id="stats-orders">Loading...</div>
        </div>
      </div>

      <div class="admin-card" style="margin-top: 20px; cursor: default;">
        <h2>Sales per product</h2>
        <div id="stats-products">Loading...</div>
      </div>

      <p id="stats-message" aria-live="polite"></p>

      <button id="stats-back" type="button"
        style="background:#173d32;color:white;padding:12px 22px;border:0;border-radius:6px;cursor:pointer;margin-top:20px;">
        ← Back
      </button>
    </main>
  `;

  document.getElementById("logout").addEventListener("click", logout);
  document.getElementById("stats-back").addEventListener("click", renderAdmin);

  const message = document.getElementById("stats-message");

  try {
    const response = await fetch("/api/sales-stats", {
      credentials: "same-origin"
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not load sales statistics.");
    }

    document.getElementById("stats-revenue").textContent =
      euro(data.totals.revenueCents / 100);

    document.getElementById("stats-orders").textContent =
      data.totals.orderCount;

    const productsContainer = document.getElementById("stats-products");

    if (!data.products.length) {
      productsContainer.textContent = "No completed sales yet.";
    } else {
      productsContainer.innerHTML = `
        <table style="width:100%;border-collapse:collapse;text-align:left;">
          <thead>
            <tr>
              <th style="padding:10px;">Product</th>
              <th style="padding:10px;">Quantity sold</th>
              <th style="padding:10px;">Revenue</th>
            </tr>
          </thead>
          <tbody>
            ${data.products.map(product => `
              <tr>
                <td style="padding:10px;">${escapeHTML(product.product_name)}</td>
                <td style="padding:10px;">${product.quantity_sold}</td>
                <td style="padding:10px;">${euro(product.revenue_cents / 100)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    }
  } catch (error) {
    message.textContent = error.message;
  }
}


async function renderOrderHistory() {
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-brand">🎄 Christmas POS</div>
      <div class="topbar-right">
        <span>🛡️ Administrator</span>
        <button class="logout-button" id="logout">Logout</button>
      </div>
    </header>

    <main class="admin-page">
      <h1>Order history</h1>
      <p>View the latest 200 orders.</p>

      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:20px;">
        <select id="order-filter" style="padding:10px;font:inherit;">
          <option value="all">All orders</option>
          <option value="open">Active orders</option>
          <option value="completed">Completed orders</option>
          <option value="cancelled">Cancelled orders</option>
        </select>
        <button id="orders-refresh" type="button"
          style="background:#245846;color:white;padding:10px 18px;border:0;border-radius:6px;cursor:pointer;">
          Refresh
        </button>
      </div>

      <p id="orders-message" aria-live="polite"></p>
      <div id="orders-list">Loading orders...</div>

      <button id="orders-back" type="button"
        style="background:#173d32;color:white;padding:12px 22px;border:0;border-radius:6px;cursor:pointer;margin-top:20px;">
        ← Back
      </button>
    </main>
  `;

  document.getElementById("logout").addEventListener("click", logout);
  document.getElementById("orders-back").addEventListener("click", renderAdmin);

  const filter = document.getElementById("order-filter");
  const list = document.getElementById("orders-list");
  const message = document.getElementById("orders-message");

  let orders = [];

  function renderOrders() {
    const selectedStatus = filter.value;

    const filteredOrders = selectedStatus === "all"
      ? orders
      : orders.filter(order => order.status === selectedStatus);

    if (!filteredOrders.length) {
      list.textContent = "No orders found.";
      return;
    }

    list.innerHTML = filteredOrders.map(order => {
      const statusLabels = {
        open: "Active",
        completed: "Completed",
        cancelled: "Cancelled"
      };

      const productionLabels = {
        pending: "Waiting",
        in_progress: "In preparation",
        ready: "Ready"
      };

      const date = new Date(order.createdAt * 1000)
        .toLocaleString("de-DE");

      return `
        <div class="admin-card"
          style="cursor:default;margin-bottom:15px;max-width:900px;">

          <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <h2>Order #${order.orderNumber}</h2>
            <strong>${statusLabels[order.status] || escapeHTML(order.status)}</strong>
          </div>

          <p>${escapeHTML(date)}</p>

          ${order.items.map(item => `
            <div style="display:flex;justify-content:space-between;gap:12px;margin:8px 0;">
              <span>${item.quantity} × ${escapeHTML(item.productName)}</span>
              <span>${euro(item.lineTotalCents / 100)}</span>
            </div>
          `).join("")}

          <hr>

          <div style="display:flex;justify-content:space-between;font-weight:bold;">
            <span>Total</span>
            <span>${euro(order.totalCents / 100)}</span>
          </div>

          ${order.status === "open" ? `
            <p>Production: ${productionLabels[order.productionStatus] || escapeHTML(order.productionStatus)}</p>
          ` : ""}

          ${order.status === "cancelled" && order.cancellationReason ? `
            <p>Cancellation reason: ${escapeHTML(order.cancellationReason)}</p>
          ` : ""}
        </div>
      `;
    }).join("");
  }

  async function loadOrders() {
    list.textContent = "Loading orders...";
    message.textContent = "";

    try {
      const response = await fetch("/api/order-history", {
        credentials: "same-origin"
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not load orders.");
      }

      orders = data.orders;
      renderOrders();
    } catch (error) {
      list.textContent = "";
      message.textContent = error.message;
    }
  }

  filter.addEventListener("change", renderOrders);
  document.getElementById("orders-refresh")
    .addEventListener("click", loadOrders);

  await loadOrders();
}
