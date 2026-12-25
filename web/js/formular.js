// Kontaktný formulár. Je samostatný, aby ho chyba v inom skripte nezastavila,
// a bez JavaScriptu sa odošle priamo na Formspree.
(() => {
    const formular = document.getElementById('formular');
    if (!formular) return;
    const tlacidlo = formular.querySelector('button[type="submit"]');
    const stav = document.getElementById('stav');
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
        const data = new FormData(formular);
        const mail = document.createElement('a');
        mail.href = `mailto:${EMAIL}?subject=${encodeURIComponent('Správa z webu')}&body=${encodeURIComponent(data.get('message'))}`;
        mail.textContent = EMAIL;
        const tel = document.createElement('a');
        tel.href = 'tel:+421905446150';
        tel.textContent = '+421 905 446 150';
        stav.append(' Môžete napísať na ', mail, ' alebo zavolať na ', tel, '.');
    }

    function chybaPola(pole) {
        if (!pole.value.trim()) {
            return { name: 'Napíšte, ako sa voláte.', email: 'Napíšte e-mail, na ktorý vám odpovieme.', message: 'Napíšte nám, čo potrebujete.' }[pole.name];
        }
        return pole.validity.typeMismatch ? 'Skontrolujte e-mail, má mať tvar meno@domena.sk.' : '';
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

        odosielam = true;
        tlacidlo.textContent = 'Odosielam…';
        tlacidlo.setAttribute('aria-disabled', 'true');
        ukaz('caka', 'Odosielame vašu správu.', '');
        const prerusenie = new AbortController();
        const casovac = setTimeout(() => prerusenie.abort(), LIMIT);
        try {
            const odpoved = await fetch(formular.action, {
                method: 'POST',
                body: new FormData(formular),
                headers: { Accept: 'application/json' },
                signal: prerusenie.signal,
            });
            if (odpoved.ok) {
                formular.reset();
                ukaz('ok', 'Správa odišla.', 'Ďakujeme, čoskoro sa vám ozveme.');
            } else {
                ukaz('chyba', 'Správu sa nepodarilo odoslať.', 'Text zostal vo formulári, môžete to skúsiť znova.', true);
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
            tlacidlo.textContent = 'Odoslať správu';
            tlacidlo.removeAttribute('aria-disabled');
            stav.focus({ preventScroll: true });
            stav.scrollIntoView({ block: 'nearest' });
        }
    });
})();
