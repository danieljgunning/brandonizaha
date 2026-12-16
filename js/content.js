// ─────────────────────────────────────────────────────────────
// Gallery photos, newest first, from instagram.com/brandonizaha.
// img   – file in assets/ig/          link – the post on Instagram
// pos   – square-crop focus (CSS object-position), hand-picked per photo
// feature – shown as the large 2×2 tile (keep exactly one, so the grid
//           stays a full rectangle: 16 small + 1 large = 5 rows of 4)
// zoom  – optional extra crop (e.g. to hide a scanned border)
// ─────────────────────────────────────────────────────────────
window.GALLERY = [
  { img: "assets/ig/ig-01.jpg", link: "https://www.instagram.com/p/DfgY2lbn2CC/", date: "2026-11-08", pos: "50% 100%" },
  { img: "assets/ig/ig-02.jpg", link: "https://www.instagram.com/p/De3Rc24n3EY/", date: "2026-10-23", pos: "50% 70%" },
  { img: "assets/ig/ig-03.jpg", link: "https://www.instagram.com/p/Demj-UEiUMd/", date: "2026-10-17", pos: "50% 80%" },
  { img: "assets/ig/ig-04.jpg", link: "https://www.instagram.com/p/DUwZnq9ExQB/", date: "2026-02-14", pos: "50% 55%" },
  { img: "assets/ig/ig-05.jpg", link: "https://www.instagram.com/p/DUavHyliTP6/", date: "2026-02-06", pos: "50% 25%" },
  { img: "assets/ig/ig-06.jpg", link: "https://www.instagram.com/p/DUXXpZEiRl-/", date: "2026-02-04", pos: "50% 50%" },
  { img: "assets/ig/ig-07.jpg", link: "https://www.instagram.com/p/DTUB43ciVHt/", date: "2026-01-09", pos: "50% 50%" },
  { img: "assets/ig/ig-DCol6dzStFk.jpg", link: "https://www.instagram.com/p/DCol6dzStFk/", date: "2024-11-21", pos: "50% 15%" },
  { img: "assets/ig/ig-08.jpg", link: "https://www.instagram.com/p/DCGDrHnyblt/", date: "2024-11-07", pos: "50% 20%" },
  { img: "assets/ig/ig-09.jpg", link: "https://www.instagram.com/p/C73e6-lyvdh/", date: "2024-06-06", pos: "50% 50%", feature: true },
  { img: "assets/ig/ig-10.jpg", link: "https://www.instagram.com/p/C122hNESENn/", date: "2024-01-08", pos: "50% 80%" },
  { img: "assets/ig/ig-11.jpg", link: "https://www.instagram.com/p/CpML0OsSsYX/", date: "2023-02-27", pos: "50% 60%" },
  { img: "assets/ig/ig-12.jpg", link: "https://www.instagram.com/p/CeTg_EbPSCu/", date: "2022-06-02", pos: "50% 75%" },
  { img: "assets/ig/ig-CRiFaO8rgwu.jpg", link: "https://www.instagram.com/p/CRiFaO8rgwu/", date: "2021-07-20", pos: "50% 40%" },
  { img: "assets/ig/ig-B2_gJuXh_ED.jpg", link: "https://www.instagram.com/p/B2_gJuXh_ED/", date: "2019-09-29", pos: "50% 60%" },
  { img: "assets/ig/ig-B2RbobVB-7o.jpg", link: "https://www.instagram.com/p/B2RbobVB-7o/", date: "2019-09-11", pos: "50% 50%" },
  { img: "assets/ig/ig-BaIloK-g9UW.jpg", link: "https://www.instagram.com/p/BaIloK-g9UW/", date: "2017-10-11", pos: "35% 18%", zoom: 1.08 },
];
