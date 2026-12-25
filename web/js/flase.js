// Ročná výroba: každá bodka je jedna fľaša, uložené ako v pivnici, v striedavých radoch.
(() => {
    const VSETKY = 30000;
    const ISTE = 20000;
    const canvas = document.getElementById('flase');
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;

    const pokojne = matchMedia('(prefers-reduced-motion: reduce)');
    let sirka = 0, roztec = 0, vyskaRadu = 0, naRad = 0, hotovo = 0, snimka = 0, spustene = false;

    function priprav() {
        const nova = canvas.clientWidth;
        if (!nova || nova === sirka) return false;
        sirka = nova;
        const mierka = Math.min(devicePixelRatio || 1, 3);
        // rozostupy na celé pixely, inak sa v poli objavia pásy
        roztec = Math.round(Math.min(7.2, Math.max(3.4, sirka / 250)) * mierka / 2) * 2 / mierka;
        vyskaRadu = Math.round(roztec * 0.866 * mierka) / mierka;
        naRad = Math.floor(sirka / roztec - 0.5);
        const vyska = Math.ceil(VSETKY / naRad) * vyskaRadu + roztec;
        canvas.style.height = `${vyska}px`;
        canvas.width = Math.round(sirka * mierka);
        canvas.height = Math.round(vyska * mierka);
        ctx.scale(mierka, mierka);
        hotovo = 0;
        return true;
    }

    function dokresli(po) {
        const okraj = Math.floor((sirka - (naRad + 0.5) * roztec) / 2) + roztec / 2;
        const r = roztec * 0.34;
        for (const [od, do_, farba] of [[0, ISTE, '#dcae63'], [ISTE, VSETKY, '#565664']]) {
            ctx.fillStyle = farba;
            ctx.beginPath();
            for (let i = Math.max(od, hotovo); i < Math.min(do_, po); i++) {
                const rad = Math.floor(i / naRad);
                const x = okraj + ((i % naRad) + (rad % 2) / 2) * roztec;
                const y = roztec / 2 + rad * vyskaRadu;
                ctx.moveTo(x + r, y);
                ctx.arc(x, y, r, 0, 6.2832);
            }
            ctx.fill();
        }
        hotovo = po;
    }

    function napln() {
        spustene = true;
        cancelAnimationFrame(snimka);
        if (pokojne.matches) return dokresli(VSETKY);
        const start = performance.now();
        const krok = (cas) => {
            const t = Math.min(1, Math.max(0, cas - start) / 2600);
            dokresli(Math.round(VSETKY * t * (2 - t)));
            if (t < 1) snimka = requestAnimationFrame(krok);
        };
        snimka = requestAnimationFrame(krok);
    }

    priprav();
    new IntersectionObserver((zaznamy, pozorovatel) => {
        if (!zaznamy.some((z) => z.isIntersecting)) return;
        pozorovatel.disconnect();
        napln();
    }, { rootMargin: '0px 0px -15% 0px' }).observe(canvas);
    new ResizeObserver(() => {
        if (priprav() && spustene) {
            cancelAnimationFrame(snimka);
            dokresli(VSETKY);
        }
    }).observe(canvas);
})();
