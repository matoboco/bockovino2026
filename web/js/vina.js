// Poháre na prestieraní: naraz je otvorený jeden popis. Bez skriptu sú viditeľné všetky.
(() => {
    const vzorky = [...document.querySelectorAll('.vzorka')];
    const otvor = (id) => {
        for (const vzorka of vzorky) {
            const otvorena = vzorka.id === id;
            vzorka.setAttribute('aria-expanded', String(otvorena));
            document.getElementById(`${vzorka.id}-popis`).hidden = !otvorena;
        }
    };
    for (const vzorka of vzorky) {
        vzorka.addEventListener('click', () => {
            const bolaOtvorena = vzorka.getAttribute('aria-expanded') === 'true';
            const pred = vzorka.getBoundingClientRect().top;
            otvor(bolaOtvorena ? null : vzorka.id);
            // keď sa zavrie popis nad pohárom, pohár zostane pod prstom
            window.scrollBy({ top: vzorka.getBoundingClientRect().top - pred, behavior: 'instant' });
        });
    }
    const zAdresy = vzorky.find((vzorka) => `#${vzorka.id}` === location.hash);
    otvor(zAdresy?.id ?? 'veltlin');
})();
