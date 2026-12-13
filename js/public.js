// Shared header, footer and settings for the public pages (About, Contact, Privacy, Terms).
import { auth, applySiteSettings } from "./api.js";

const here = location.pathname.split("/").pop() || "index.html";
const loggedIn = auth.isLoggedIn();
const link = (href, text) => `<a href="${href}"${href === here ? ' aria-current="page"' : ""}>${text}</a>`;

const header = document.getElementById("siteHeader");
if (header) {
    header.className = "nav";
    header.innerHTML = `
    <div class="wrap nav-in">
      <a href="index.html" class="brand"><span data-logo class="brand-mark" aria-hidden="true">J</span><span data-site-name>JAMB Prep</span></a>
      <button class="nav-toggle" id="navToggle" aria-expanded="false" aria-controls="navLinks">Menu</button>
      <nav class="nav-links" id="navLinks" aria-label="Main">
        ${link("index.html", "Home")}${link("about.html", "About")}${link("contact.html", "Contact")}
        ${loggedIn ? '<a class="btn btn-primary" href="dashboard.html">Dashboard</a>'
            : '<a href="login.html">Log in</a><a class="btn btn-primary" href="register.html">Register free</a>'}
      </nav>
    </div>`;
    const toggle = document.getElementById("navToggle");
    const links = document.getElementById("navLinks");
    toggle.addEventListener("click", () => {
        const open = links.classList.toggle("open");
        toggle.setAttribute("aria-expanded", open);
    });
}

const footer = document.getElementById("siteFooter");
if (footer) {
    footer.className = "footer";
    footer.innerHTML = `
    <div class="wrap">
      <div class="foot-grid">
        <div>
          <h3 data-site-name>JAMB Prep</h3>
          <p data-tagline>Study smarter for UTME.</p>
          <p>Not affiliated with JAMB.</p>
        </div>
        <div>
          <h3>Company</h3>
          <ul><li><a href="about.html">About</a></li><li><a href="contact.html">Contact</a></li></ul>
        </div>
        <div>
          <h3>Legal</h3>
          <ul><li><a href="privacy.html">Privacy Policy</a></li><li><a href="terms.html">Terms of Use</a></li></ul>
        </div>
        <div>
          <h3>Community</h3>
          <ul data-social><li data-whatsapp-block><a data-whatsapp="footer" href="#" target="_blank" rel="noopener noreferrer">WhatsApp group</a></li></ul>
        </div>
      </div>
      <div class="foot-bot">© <span>${new Date().getFullYear()}</span> <span data-site-name>JAMB Prep</span></div>
    </div>`;
}

// Settings (site name, contact email, WhatsApp link) fill the page after the header and footer exist.
applySiteSettings().then((s) => {
    document.querySelectorAll("a[data-contact]").forEach((a) => {
        if (s.contact_email) { a.href = `mailto:${s.contact_email}`; a.textContent = s.contact_email; }
        else { (a.closest("[data-contact-block]") || a).hidden = true; }
    });
});