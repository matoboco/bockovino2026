// Kontaktný formulár. Je samostatný, aby ho chyba v inom skripte nezastavila.
// Odosiela na /api/contact (worker/), pred robotmi ho chráni Cloudflare Turnstile.
(() => {
    const formular = document.getElementById('formular');
    if (!formular) return;
    const tlacidlo = formular.querySelector('button[type="submit"]');
    const stav = document.getElementById('stav');
    const miesto = document.getElementById('overenie');
    const polia = [...formular.querySelectorAll('input, textarea')];
    const EMAIL = ['vino', 'mbocko.sk'].join('@');
    const LIMIT = 20000;
    let odosielam = false;

    formular.noValidate = true;

    function ukaz(druh, nadpis, text, nahrada = false) {
        stav.dataset.stav = druh;
        const silny = document.createElement('strong');
        silny.textContent = nadpis;
        stav.replaceChildren(silny, ` ${text}`);
        if (!nahrada) return;
        const mail = document.createElement('a');
        mail.href = `mailto:${EMAIL}?subject=${encodeURIComponent('Správa z webu')}&body=${encodeURIComponent(formular.elements.message.value)}`;
        mail.textContent = EMAIL;
        const tel = document.createElement('a');
        tel.href = 'tel:+421905446150';
        tel.textContent = '+421 905 446 150';
        stav.append(' Môžete napísať na ', mail, ' alebo zavolať na ', tel, '.');
    }

    function dokonci() {
        stav.focus({ preventScroll: true });
        stav.scrollIntoView({ block: 'nearest' });
    }

    // --- Polia ---

    function chybaPola(pole) {
        if (!pole.value.trim()) {
            return { name: 'Napíšte, ako sa voláte.', email: 'Napíšte e-mail, na ktorý vám odpovieme.', message: 'Napíšte nám, čo potrebujete.' }[pole.name];
        }
        // Prehliadač pustí aj adresu bez bodky v doméne, server nie.
        return pole.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pole.value.trim()) ? 'Skontrolujte e-mail, má mať tvar meno@domena.sk.' : '';
    }

    function over(pole) {
        const text = chybaPola(pole);
        const id = `${pole.id}-chyba`;
        let sprava = document.getElementById(id);
        if (!text) {
            sprava?.remove();
            pole.removeAttribute('aria-invalid');
            pole.removeAttribute('aria-describedby');
            return true;
        }
        if (!sprava) {
            sprava = document.createElement('p');
            sprava.id = id;
            sprava.className = 'chyba';
            pole.after(sprava);
        }
        sprava.textContent = text;
        pole.setAttribute('aria-invalid', 'true');
        pole.setAttribute('aria-describedby', id);
        return false;
    }

    for (const pole of polia) {
        pole.addEventListener('input', () => {
            if (pole.hasAttribute('aria-invalid')) over(pole);
        });
    }

    // --- Overenie proti robotom ---

    let token = '';
    let widget; // id vykresleného widgetu
    let priprava; // prebiehajúce načítanie Turnstile
    let klik = false; // Cloudflare čaká na zaškrtnutie políčka
    let vRade = false; // návštevník odoslal správu skôr, než overenie skončilo
    let limitOverenia;

    async function pripravOverenie() {
        const odpoved = await fetch('/api/contact/config', { signal: AbortSignal.timeout(10000) });
        const { sitekey } = await odpoved.json();
        if (!sitekey) throw new Error('Chýba sitekey');
        if (!window.turnstile) {
            await new Promise((hotovo, zle) => {
                const skript = document.createElement('script');
                skript.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
                const koniec = () => { skript.remove(); zle(new Error('Turnstile sa nenačítal')); };
                const casovac = setTimeout(koniec, 15000);
                skript.onload = () => { clearTimeout(casovac); hotovo(); };
                skript.onerror = () => { clearTimeout(casovac); koniec(); };
                document.head.append(skript);
            });
        }
        widget = window.turnstile.render(miesto, {
            sitekey,
            action: 'contact',
            language: 'sk',
            theme: 'light',
            appearance: 'interaction-only',
            size: miesto.parentElement.clientWidth < 340 ? 'compact' : 'flexible',
            'before-interactive-callback': () => { klik = true; if (vRade) cakaj(); },
            'after-interactive-callback': () => { klik = false; },
            'expired-callback': () => { token = ''; },
            'error-callback': () => { token = ''; return true; }, // Turnstile to skúša znova sám
            callback: (novy) => {
                token = novy;
                klik = false;
                if (!vRade) return;
                zrusRad();
                formular.requestSubmit();
            },
        });
    }

    function spustiOverenie() {
        priprava ??= pripravOverenie().catch(() => {
            priprava = undefined; // ďalší pokus o odoslanie to skúsi znova
            if (vRade) overenieZlyhalo();
        });
    }

    function zrusRad() {
        clearTimeout(limitOverenia);
        vRade = false;
        tlacidlo.removeAttribute('aria-disabled');
    }

    function overenieZlyhalo() {
        zrusRad();
        if (widget !== undefined) window.turnstile.reset(widget);
        ukaz('chyba', 'Správa neodišla, overenie proti robotom sa nepodarilo.', 'Text zostal vo formulári, môžete to skúsiť znova.', true);
        dokonci();
    }

    function cakaj() {
        vRade = true;
        tlacidlo.setAttribute('aria-disabled', 'true');
        clearTimeout(limitOverenia);
        if (klik) { // na kliknutie človeka sa čaká bez časového limitu
            ukaz('caka', 'Zaškrtnite, prosím, políčko nad tlačidlom.', 'Správa sa potom odošle sama.');
            setTimeout(() => miesto.scrollIntoView({ block: 'center' }), 300); // až keď sa políčko rozbalí
            return;
        }
        limitOverenia = setTimeout(overenieZlyhalo, LIMIT);
        ukaz('caka', 'Overujeme, že nie ste robot.', 'Správa sa potom odošle sama.');
    }

    // Cudzí skript sa načíta až vtedy, keď niekto formulár naozaj použije.
    for (const udalost of ['focusin', 'input', 'pointerdown']) {
        formular.addEventListener(udalost, ({ target }) => {
            if (polia.includes(target)) spustiOverenie();
        });
    }

    // --- Odoslanie ---

    formular.addEventListener('submit', async (udalost) => {
        udalost.preventDefault();
        if (odosielam) {
            ukaz('caka', 'Správa sa ešte odosiela.', 'Chvíľu počkajte.');
            return;
        }
        const zle = polia.filter((pole) => !over(pole));
        if (zle.length) {
            stav.replaceChildren();
            zle[0].focus();
            return;
        }
        if (!token) {
            if (vRade) return;
            cakaj();
            spustiOverenie();
            return;
        }

        odosielam = true;
        tlacidlo.textContent = 'Odosielam…';
        tlacidlo.setAttribute('aria-disabled', 'true');
        ukaz('caka', 'Odosielame vašu správu.', '');
        const prerusenie = new AbortController();
        const casovac = setTimeout(() => prerusenie.abort(), LIMIT);
        try {
            const { name, email, message } = formular.elements;
            const odpoved = await fetch('/api/contact', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: name.value, email: email.value, message: message.value, turnstileToken: token }),
                signal: prerusenie.signal,
            });
            const vysledok = await odpoved.json().catch(() => ({}));
            if (odpoved.ok && vysledok.success) {
                formular.reset();
                ukaz('ok', 'Správa odišla.', 'Ďakujeme, čoskoro sa vám ozveme.');
            } else {
                ukaz('chyba', 'Správu sa nepodarilo odoslať.', `${vysledok.error ? `${vysledok.error} ` : ''}Text zostal vo formulári, môžete to skúsiť znova.`, true);
            }
        } catch {
            if (prerusenie.signal.aborted) {
                ukaz('chyba', 'Odosielanie trvá príliš dlho.', 'Nevieme, či správa prišla. Text zostal vo formulári.', true);
            } else {
                ukaz('chyba', 'Správa neodišla, nepodarilo sa pripojiť.', 'Text zostal vo formulári, skontrolujte internet a skúste to znova.', true);
            }
        } finally {
            clearTimeout(casovac);
            odosielam = false;
            token = ''; // platí len na jedno odoslanie
            window.turnstile.reset(widget);
            tlacidlo.textContent = 'Odoslať správu';
            tlacidlo.removeAttribute('aria-disabled');
            dokonci();
        }
    });
})();
