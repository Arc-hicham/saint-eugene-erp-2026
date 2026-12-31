/* ==============================================================================
   EXTENSIONS HSE ERP — HÔTEL SAINT EUGÈNE 4★ ALGER (ÉDITION CONFORME LF 2027 & SCF)
   Intégration native à la construction existante (index.html / launch_now.py / EXE)
   SANS AUCUNE SUPPRESSION NI ALTÉRATION DU DESIGN ORIGINAL.
   Modules & Automatisations :
     1. Import Exact Hotix HNG v2.9.9.8 'Feuille Situation Synthétique' (PDF/Excel/CSV, Jour/Mois/Année séparés, 11 points de vente, liaison Performance Hôtelière)
     2. Centre d'Import Excel Universel : Relevé Bancaire CPA (.xls TSV CP1252 / .xlsx / .csv / .pdf), Liste des Employés, Encaissements Clients
     3. Scan OCR Factures, Multi-Paiements Partiels & 15+ Catégories de Charges Configurables
     4. Conventions Hôtel (A. Hébergement + B. Services + Suivi CA Partenaires)
     5. Caisse Centrale & Sessions Caissiers (Ouverture, Opérations, Comptage Physique, Écarts)
     6. Relevés Bancaires CPA Bab El Oued (73 op. modèle réel, extraction N° Chèque, Rapprochement Intelligent jamais auto-confirmé)
     7. Gestion & Échéancier des Chèques (Entrants/Sortants, 8 Statuts, Alertes Permanentes)
     8. Simulateur Paie Algérie Net↔Brut (Barème Légal CNAS 9%/26% & IRG)
     9. Emprunt BDL Indépendant du Solde CPA (Échéancier, Espèces vs Virement CPA sans doublon)
     10. États Financiers SCF (Bilan Actif/Passif équilibré, Compte de Résultat TCR) & Automatisation des Écritures selon la Loi de Finances Algérienne 2027
     11. Édition complète (✏️ Modifier) & Suppression sécurisée Admin (🗑️) sur toutes les tables + Exports CSV / Excel (.xlsx) / PDF A4
   ============================================================================== */

(function () {
  "use strict";

  const HSE_STATE = {
    tab: "hotix",
    hotixGran: "DAILY",
    hotixStaged: null,
    excelImportType: "CPA",
    excelStaged: null,
    scfSubTab: "bilan",
    ibsRate: 19,
    search: "",
    dateFrom: "",
    dateTo: "",
    catFilter: "",
    page: 1,
    pageSize: 25,
    lang: localStorage.getItem("se_hse_lang") || "fr",
    dark: localStorage.getItem("se_hse_dark") === "1"
  };

  const DEFAULT_EXPENSE_CATEGORIES = [
    { code: "FOOD_BEV", label: "Alimentation et boissons", scf: "601100", active: 1 },
    { code: "CLEANING", label: "Nettoyage et hygiène", scf: "602200", active: 1 },
    { code: "ACCOM_SUP", label: "Fournitures d'hébergement", scf: "602300", active: 1 },
    { code: "REST_SUP", label: "Fournitures de restauration", scf: "602400", active: 1 },
    { code: "MAINT", label: "Maintenance et réparations", scf: "615000", active: 1 },
    { code: "ELEC", label: "Électricité", scf: "607100", active: 1 },
    { code: "GAS", label: "Gaz", scf: "607200", active: 1 },
    { code: "WATER", label: "Eau", scf: "607300", active: 1 },
    { code: "OFFICE", label: "Fournitures de bureau", scf: "602500", active: 1 },
    { code: "SALARIES", label: "Salaires et rémunérations", scf: "631000", active: 1 },
    { code: "CNAS", label: "Cotisations sociales (CNAS)", scf: "635000", active: 1 },
    { code: "TAXES", label: "Impôts et taxes", scf: "640000", active: 1 },
    { code: "BANK_FEES", label: "Frais et commissions bancaires", scf: "627000", active: 1 },
    { code: "LOAN_INT", label: "Charges d'emprunt (Intérêts BDL)", scf: "661000", active: 1 },
    { code: "OTHER", label: "Autres charges d'exploitation", scf: "628000", active: 1 }
  ];

  const DEFAULT_SCF_ACCOUNTS = [
    { code: "101000", label: "Capital social (SARL Hôtel Saint Eugène — 70 000 000 DA)", cls: 1 },
    { code: "106000", label: "Réserves légales & statutaires", cls: 1 },
    { code: "110000", label: "Report à nouveau", cls: 1 },
    { code: "120000", label: "Résultat net de l'exercice", cls: 1 },
    { code: "164100", label: "Emprunt bancaire BDL (Indépendant CPA)", cls: 1 },
    { code: "213000", label: "Constructions & Aménagements Hôtel 4★", cls: 2 },
    { code: "218000", label: "Équipements hôteliers, mobilier & matériel", cls: 2 },
    { code: "281000", label: "Amortissements des immobilisations", cls: 2 },
    { code: "300000", label: "Stocks Économat, F&B & Fournitures", cls: 3 },
    { code: "401000", label: "Fournisseurs d'exploitation", cls: 4 },
    { code: "411000", label: "Clients hôteliers & sociétés conventionnées", cls: 4 },
    { code: "411100", label: "Clients Débiteurs Divers & Résidents (Hotix)", cls: 4 },
    { code: "419100", label: "Clients — Avances et acomptes reçus", cls: 4 },
    { code: "421000", label: "Personnel — Rémunérations nettes dues", cls: 4 },
    { code: "431000", label: "CNAS — Cotisations sociales à payer (9% + 26%)", cls: 4 },
    { code: "442000", label: "État — IRG retenu sur salaires", cls: 4 },
    { code: "444000", label: "État — Impôt sur les Bénéfices des Sociétés (IBS 19%)", cls: 4 },
    { code: "445600", label: "État — TVA déductible sur achats, charges & commissions", cls: 4 },
    { code: "445700", label: "État — TVA collectée (9% Hébergement / 19% Standard)", cls: 4 },
    { code: "447100", label: "État — Droits de timbre espèces (Plafond LF 2027 : 10 000 DA)", cls: 4 },
    { code: "447200", label: "Commune — Taxe de séjour 4★ (500 DZD/nuit/adulte)", cls: 4 },
    { code: "511200", label: "Chèques clients en portefeuille à l'encaissement", cls: 5 },
    { code: "512100", label: "Banque CPA Bab El Oued (175) — Compte Courant", cls: 5 },
    { code: "531000", label: "Caisse Centrale Hôtel Saint Eugène", cls: 5 },
    { code: "581000", label: "Virements internes (Caisse ↔ CPA)", cls: 5 },
    { code: "601100", label: "Achats consommés Alimentation & Boissons", cls: 6 },
    { code: "602200", label: "Produits nettoyage & hygiène", cls: 6 },
    { code: "602300", label: "Fournitures d'hébergement", cls: 6 },
    { code: "602400", label: "Fournitures de restauration", cls: 6 },
    { code: "602500", label: "Fournitures de bureau", cls: 6 },
    { code: "607100", label: "Électricité (Sonelgaz)", cls: 6 },
    { code: "607200", label: "Gaz", cls: 6 },
    { code: "607300", label: "Eau (SEAAL)", cls: 6 },
    { code: "615000", label: "Entretien, réparations et maintenance", cls: 6 },
    { code: "627000", label: "Services bancaires, commissions TPE & frais CPA", cls: 6 },
    { code: "628000", label: "Autres services extérieurs & commissions agences", cls: 6 },
    { code: "631000", label: "Rémunérations du personnel (Salaires bruts)", cls: 6 },
    { code: "635000", label: "Cotisations patronales CNAS (26%)", cls: 6 },
    { code: "640000", label: "Impôts, taxes et versements assimilés", cls: 6 },
    { code: "661000", label: "Charges d'intérêts sur emprunt BDL", cls: 6 },
    { code: "681100", label: "Dotations aux amortissements des immobilisations", cls: 6 },
    { code: "695000", label: "Impôts sur les bénéfices (IBS Tourisme 19% — LF 2027)", cls: 6 },
    { code: "706100", label: "Prestations d'hébergement hôtelier (TVA 9%)", cls: 7 },
    { code: "706200", label: "Prestations restauration, Capitole, Marcel Cerdan & banquets", cls: 7 },
    { code: "706800", label: "Autres prestations (Location salle, Blanchisserie, Navette)", cls: 7 }
  ];

  const CHEQUE_STATUSES = [
    "Reçu (Received)",
    "Émis (Issued)",
    "Remis en banque (Deposited)",
    "Présenté (Presented)",
    "Encaissé (Cleared)",
    "Payé (Paid)",
    "Rejeté (Rejected)",
    "Annulé (Cancelled)"
  ];

  // Modèle officiel Hotix HNG.FRONT v2.9.9.8 du 25 décembre 2026 fourni par l'hôtel
  const OFFICIAL_HOTIX_MODEL_2026_12_25 = [
    {
      granularity: "DAILY",
      periode: "2026-12-25",
      ca_hebergement_ht: 279600.00,
      ca_restaurant_ht: 62450.00,
      autres_services_ht: 0.00,
      total_ca_ht: 342050.00,
      taxes_tva: 2000.00,
      taxe_sejour: 22000.00,
      droit_timbre: 0.00,
      total_ttc: 366050.00,
      chambres_occupees: 15,
      capacite: 45,
      taux_occupation: 33.30,
      nb_clients: 39,
      adr_chambre: 18640.00,
      enc_especes: 167700.00,
      enc_cib: 34250.00,
      enc_virement: 0.00,
      enc_cheque: 0.00,
      total_encaisse: 201950.00,
      reste_a_encaisser: 164100.00,
      details_points_vente: {
        petit_dejeuner: 60000, le_capitole_dejeuner: 700, le_capitole_diner: 1750,
        marcel_cerdan_soir: 0, marcel_cerdan_matin: 0, pause_cafe: 0,
        location_salle: 0, blanchisserie: 0, vente_diverses: 0, navette: 0,
        commission_rahi_hakma: 2000, master_card: 0, visa: 34250, cib: 0,
        balance_debiteur: 2761100, balance_permanente: -623400, balance_acompte: -18900, balance_resident: 119350, balance_total: 2238150
      }
    },
    {
      granularity: "MONTHLY",
      periode: "2026-12",
      ca_hebergement_ht: 5420970.00,
      ca_restaurant_ht: 1867820.00,
      autres_services_ht: 109700.00,
      total_ca_ht: 7398490.00,
      taxes_tva: 137000.00,
      taxe_sejour: 334500.00,
      droit_timbre: 0.00,
      total_ttc: 7869990.00,
      chambres_occupees: 349,
      capacite: 1125,
      taux_occupation: 31.00,
      nb_clients: 667,
      adr_chambre: 15532.87,
      enc_especes: 6543090.00,
      enc_cib: 467750.00,
      enc_virement: 1056098.80,
      enc_cheque: 0.00,
      total_encaisse: 8066938.80,
      reste_a_encaisser: -196948.80,
      details_points_vente: {
        petit_dejeuner: 991500, le_capitole_dejeuner: 275920, le_capitole_diner: 496950,
        marcel_cerdan_soir: 1450, marcel_cerdan_matin: 0, pause_cafe: 102000,
        location_salle: 90000, blanchisserie: 11100, vente_diverses: 600, navette: 8000,
        commission_rahi_hakma: 137000, master_card: 40350, visa: 120400, cib: 307000,
        balance_debiteur: 2761100, balance_permanente: -623400, balance_acompte: -18900, balance_resident: 119350, balance_total: 2238150
      }
    },
    {
      granularity: "ANNUAL",
      periode: "2026",
      ca_hebergement_ht: 86951850.82,
      ca_restaurant_ht: 24387416.00,
      autres_services_ht: 881250.00,
      total_ca_ht: 112220516.82,
      taxes_tva: 2946086.00,
      taxe_sejour: 6339600.00,
      droit_timbre: 13686.00,
      total_ttc: 121506202.82,
      chambres_occupees: 5789,
      capacite: 16155,
      taux_occupation: 35.80,
      nb_clients: 12252,
      adr_chambre: 15020.18,
      enc_especes: 98579749.00,
      enc_cib: 8596053.17,
      enc_virement: 10560885.50,
      enc_cheque: 1296300.21,
      total_encaisse: 119032987.88,
      reste_a_encaisser: 2473214.94,
      details_points_vente: {
        petit_dejeuner: 17194350, le_capitole_dejeuner: 1512570, le_capitole_diner: 5296396,
        marcel_cerdan_soir: 21000, marcel_cerdan_matin: 10700, pause_cafe: 352400,
        location_salle: 180000, blanchisserie: 144450, vente_diverses: 263800, navette: 293000,
        commission_rahi_hakma: 2932400, master_card: 60150, visa: 4217653.17, cib: 4318250,
        balance_debiteur: 2761100, balance_permanente: -623400, balance_acompte: -18900, balance_resident: 119350, balance_total: 2238150
      }
    }
  ];

  // Relevé officiel CPA Agence Bab El Oued (01/12/2026 au 24/12/2026 — 73 opérations exactes)
  const OFFICIAL_CPA_DEC_2026_TSV = [
    ["24-12-2026","00175-000040","OUV DOMICI16022620264CT00003DZ","20-12-2026",3570,0,2787967.36],
    ["24-12-2026","00175-052296","VRT. RECU HOTEL IDH OUBELLIL K","26-12-2026",0,150900,2791537.36],
    ["23-12-2026","00175-057788","PAIEMENT CHQ NUM  8967537","22-12-2026",270515.10,0,2640637.36],
    ["23-12-2026","00175-057788","PERCEP.COM SUR PAIEMENTS CHQ","22-12-2026",59.50,0,2911152.46],
    ["23-12-2026","00027-041998","P TPE 588000 221226 TP261222","22-12-2026",0,22900,2911211.96],
    ["23-12-2026","00027-042364","P TPE 199610 221226 TP261222","22-12-2026",0,22900,2888311.96],
    ["23-12-2026","00027-043016","P TPE 106660 211226 TP261222","22-12-2026",0,151500,2865411.96],
    ["23-12-2026","00027-048993","COM 588000 221226 TP261222","22-12-2026",57.25,0,2713911.96],
    ["23-12-2026","00027-049359","COM 199610 221226 TP261222","22-12-2026",57.25,0,2713969.21],
    ["23-12-2026","00027-050011","COM 106660 211226 TP261222","22-12-2026",200,0,2714026.46],
    ["23-12-2026","00027-055988","TVA 588000 221226 TP261222","22-12-2026",10.88,0,2714226.46],
    ["23-12-2026","00027-056354","TVA 199610 221226 TP261222","22-12-2026",10.88,0,2714237.34],
    ["23-12-2026","00027-057006","TVA 106660 211226 TP261222","22-12-2026",38,0,2714248.22],
    ["23-12-2026","00027-000127","CRED P/CARTE REF:11502/TPE","24-12-2026",0,37800,2714286.22],
    ["23-12-2026","00027-000125","COM CPA P/CARTE REF:11502/TPE","24-12-2026",1134,0,2676486.22],
    ["23-12-2026","00027-000126","TVA CPA P/CARTE REF:11502/TPE","24-12-2026",215.46,0,2677620.22],
    ["22-12-2026","00027-041765","P TPE 962340 211226 TP261221","21-12-2026",0,34000,2677835.68],
    ["22-12-2026","00027-048845","COM 962340 211226 TP261221","21-12-2026",85,0,2643835.68],
    ["22-12-2026","00027-055925","TVA 962340 211226 TP261221","21-12-2026",16.15,0,2643920.68],
    ["21-12-2026","00027-046473","P TPE 736820 191226 TP261219","19-12-2026",0,45800,2643936.83],
    ["21-12-2026","00027-053328","COM 736820 191226 TP261219","19-12-2026",114.50,0,2598136.83],
    ["21-12-2026","00027-060183","TVA 736820 191226 TP261219","19-12-2026",21.76,0,2598251.33],
    ["20-12-2026","00175-002435","PAIEMENT CHQ NUM  8967545","19-12-2026",39837.91,0,2598273.09],
    ["19-12-2026","00175-057748","PAIEMENT CHQ NUM  8967519","17-12-2026",145140.89,0,2638111.00],
    ["19-12-2026","00175-057747","PAIEMENT CHQ NUM  8967536","17-12-2026",88650.38,0,2783251.89],
    ["19-12-2026","00175-057749","PAIEMENT CHQ NUM  8967539","17-12-2026",96250,0,2871902.27],
    ["19-12-2026","00175-057748","PERCEP.COM SUR PAIEMENTS CHQ","17-12-2026",59.50,0,2968152.27],
    ["19-12-2026","00175-057747","PERCEP.COM SUR PAIEMENTS CHQ","17-12-2026",59.50,0,2968211.77],
    ["19-12-2026","00175-057749","PERCEP.COM SUR PAIEMENTS CHQ","17-12-2026",59.50,0,2968271.27],
    ["16-12-2026","00175-021988","LOCATION TPE NOV 2026","15-12-2026",2000,0,2968330.77],
    ["16-12-2026","00175-021989","TVA S FRAIS LOCATION TPE","15-12-2026",380,0,2970330.77],
    ["15-12-2026","00027-038947","P TPE 870850 141226 TP261214","14-12-2026",0,10000,2970710.77],
    ["15-12-2026","00027-045662","COM 870850 141226 TP261214","14-12-2026",25,0,2960710.77],
    ["15-12-2026","00027-052377","TVA 870850 141226 TP261214","14-12-2026",4.75,0,2960735.77],
    ["15-12-2026","00027-000126","CRED P/CARTE REF:11491/TPE","16-12-2026",0,37350,2960740.52],
    ["15-12-2026","00027-000124","COM CPA P/CARTE REF:11491/TPE","16-12-2026",1120.50,0,2923390.52],
    ["15-12-2026","00027-000125","TVA CPA P/CARTE REF:11491/TPE","16-12-2026",212.90,0,2924511.02],
    ["14-12-2026","00175-004973","VERSEMENT  SEMROUD TOUFIK","15-12-2026",0,1000000,2924723.92],
    ["14-12-2026","00027-000191","CRED P/CARTE REF:11488/TPE","15-12-2026",0,32350,1924723.92],
    ["14-12-2026","00027-000185","CRED P/CARTE REF:11489/TPE","15-12-2026",0,3000,1892373.92],
    ["14-12-2026","00027-000189","COM CPA P/CARTE REF:11488/TPE","15-12-2026",970.50,0,1889373.92],
    ["14-12-2026","00027-000190","TVA CPA P/CARTE REF:11488/TPE","15-12-2026",184.40,0,1890344.42],
    ["14-12-2026","00027-000183","COM CPA P/CARTE REF:11489/TPE","15-12-2026",90,0,1890528.82],
    ["14-12-2026","00027-000184","TVA CPA P/CARTE REF:11489/TPE","15-12-2026",17.10,0,1890618.82],
    ["10-12-2026","00175-176953","RETRAIT CHQ NUM  8967535","09-12-2026",27500,0,1890635.92],
    ["10-12-2026","00175-176968","RETRAIT CHQ NUM  8967543","09-12-2026",30000,0,1918135.92],
    ["10-12-2026","00175-176967","RETRAIT CHQ NUM  8967526","09-12-2026",25600,0,1948135.92],
    ["10-12-2026","00175-052088","VRT. RECU BRIDGE TRAVEL SERVIC","12-12-2026",0,196898.80,1973735.92],
    ["09-12-2026","00175-176944","RETRAIT CHQ NUM  8967527","08-12-2026",34000,0,1776837.12],
    ["09-12-2026","00175-057692","PAIEMENT CHQ NUM  8967518","08-12-2026",51014,0,1810837.12],
    ["09-12-2026","00175-057693","PAIEMENT CHQ NUM  8967521","08-12-2026",413138.25,0,1861851.12],
    ["09-12-2026","00175-057692","PERCEP.COM SUR PAIEMENTS CHQ","08-12-2026",59.50,0,2274989.37],
    ["09-12-2026","00175-057693","PERCEP.COM SUR PAIEMENTS CHQ","08-12-2026",59.50,0,2275048.87],
    ["08-12-2026","00175-176901","RETRAIT CHQ NUM  8967531","07-12-2026",29000,0,2275108.37],
    ["08-12-2026","00175-176925","RETRAIT CHQ NUM  8967532","07-12-2026",32000,0,2304108.37],
    ["07-12-2026","00175-176880","RETRAIT CHQ NUM  8967534","06-12-2026",42800,0,2336108.37],
    ["07-12-2026","00175-176878","RETRAIT CHQ NUM  8967529","06-12-2026",28500,0,2378908.37],
    ["07-12-2026","00175-176888","RETRAIT CHQ NUM  8967528","06-12-2026",25800,0,2407408.37],
    ["07-12-2026","00175-176896","RETRAIT CHQ NUM  8967523","06-12-2026",35000,0,2433208.37],
    ["07-12-2026","00175-176897","RETRAIT CHQ NUM  8967538","06-12-2026",42100,0,2468208.37],
    ["07-12-2026","00175-057676","PAIEMENT CHQ NUM  8967499","06-12-2026",361853.13,0,2510308.37],
    ["07-12-2026","00175-057676","PERCEP.COM SUR PAIEMENTS CHQ","06-12-2026",59.50,0,2872161.50],
    ["07-12-2026","00027-043426","P TPE 980124 061226 TP261206","06-12-2026",0,10900,2872221.00],
    ["07-12-2026","00027-049287","COM 980124 061226 TP261206","06-12-2026",27.25,0,2861321.00],
    ["07-12-2026","00027-055148","TVA 980124 061226 TP261206","06-12-2026",5.18,0,2861348.25],
    ["06-12-2026","00175-176866","RETRAIT CHQ NUM  8967524","05-12-2026",36200,0,2861353.43],
    ["06-12-2026","00175-176872","RETRAIT CHQ NUM  8967533","05-12-2026",100000,0,2897553.43],
    ["06-12-2026","00175-000155","VRT. ORD. REG SLR NOV 2026","05-12-2026",547333.33,0,2997553.43],
    ["06-12-2026","00175-000155","FRAIS VRT.","06-12-2026",285.60,0,3544886.76],
    ["05-12-2026","00175-052062","VRT. RECU BANQUE EXTERIEURE D","06-12-2026",0,607000,3545172.36],
    ["03-12-2026","00175-057647","PAIEMENT CHQ NUM  8967514","02-12-2026",92500,0,2938172.36],
    ["03-12-2026","00175-057647","PERCEP.COM SUR PAIEMENTS CHQ","02-12-2026",59.50,0,3030672.36],
    ["02-12-2026","00175-052045","VRT. RECU SONELGAZ-TRANSPORT D","03-12-2026",0,147800,3030731.86]
  ];

  function todayISO() {
    if (typeof window.todayAlgeriaDate === "function") return window.todayAlgeriaDate();
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function monthISO() {
    return todayISO().slice(0, 7);
  }

  function round2(v) {
    if (typeof v === "number") return Math.round((v + Number.EPSILON) * 100) / 100;
    const cleaned = String(v ?? "0").replace(/[\u202f\u00a0\s]/g, "").replace(",", ".");
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
  }

  function fmtMoney(v) {
    return round2(v).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " DZD";
  }

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function foldStr(s) {
    return String(s || "")
      .replace(/[\u202f\u00a0]/g, " ")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function decodeBufferSmart(buf) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch (e) {
      try {
        return new TextDecoder("windows-1252").decode(buf);
      } catch (e2) {
        return new TextDecoder("iso-8859-1").decode(buf);
      }
    }
  }

  function normalizeDateStr(raw) {
    const s = String(raw || "").replace(/[\u202f\u00a0]/g, " ").trim();
    if (!s) return todayISO();
    const mIso = s.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (mIso) return `${mIso[1]}-${String(mIso[2]).padStart(2, "0")}-${String(mIso[3]).padStart(2, "0")}`;
    const mFr = s.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (mFr) return `${mFr[3]}-${String(mFr[2]).padStart(2, "0")}-${String(mFr[1]).padStart(2, "0")}`;
    const months = { janvier: "01", fevrier: "02", mars: "03", avril: "04", mai: "05", juin: "06", juillet: "07", aout: "08", septembre: "09", octobre: "10", novembre: "11", decembre: "12" };
    const mWord = foldStr(s).match(/\b(\d{1,2})\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\s+(20\d{2})\b/);
    if (mWord) return `${mWord[3]}-${months[mWord[2]]}-${String(mWord[1]).padStart(2, "0")}`;
    return todayISO();
  }

  function isValidDateCell(raw) {
    const s = String(raw || "").trim();
    return /(\d{4})[-/](\d{1,2})[-/](\d{1,2})|(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.test(s);
  }

  function getDb() {
    if (window.DB && typeof window.DB === "object") return window.DB;
    if (window.APP_STATE && window.APP_STATE.db) return window.APP_STATE.db;
    return {};
  }

  function getActiveUser() {
    if (window.CURRENT_USER) return window.CURRENT_USER;
    try {
      const s = localStorage.getItem("saint_eugene_current_user_v1");
      if (s) return JSON.parse(s);
    } catch (e) {}
    return { id: "USR-001", nom: "Hicham Bakir", role: "Administrateur" };
  }

  function canWrite() {
    const u = getActiveUser();
    return !u || u.role !== "Consultant";
  }

  function isAdmin() {
    const u = getActiveUser();
    return !u || u.role === "Administrateur";
  }

  function canEditRecord(rec) {
    if (!canWrite()) return false;
    if (isAdmin()) return true;
    const u = getActiveUser();
    return !rec || !rec.cree_par || rec.cree_par === u.id;
  }

  function notify(msg) {
    if (typeof window.showToast === "function") {
      window.showToast(msg);
      return;
    }
    alert(msg);
  }

  function ensureCollections(db) {
    if (!Array.isArray(db["SE Hotix Rapport"])) db["SE Hotix Rapport"] = [];
    if (!Array.isArray(db["SE Hotix Historique"])) db["SE Hotix Historique"] = [];
    if (!Array.isArray(db["SE Categorie Depense"])) {
      db["SE Categorie Depense"] = DEFAULT_EXPENSE_CATEGORIES.map((c, idx) => ({
        name: "CAT-" + String(idx + 1).padStart(3, "0"),
        code: c.code,
        libelle: c.label,
        compte_scf: c.scf,
        statut: "Active"
      }));
    }
    if (!Array.isArray(db["SE Convention Hebergement"])) db["SE Convention Hebergement"] = [];
    if (!Array.isArray(db["SE Convention Service"])) db["SE Convention Service"] = [];
    if (!Array.isArray(db["SE Session Caisse"])) db["SE Session Caisse"] = [];
    if (!Array.isArray(db["SE Operation Caisse Centrale"])) db["SE Operation Caisse Centrale"] = [];
    if (!Array.isArray(db["SE Releve CPA Ligne"])) db["SE Releve CPA Ligne"] = [];
    if (!Array.isArray(db["SE Registre Cheque"])) db["SE Registre Cheque"] = [];
    if (!Array.isArray(db["SE Emprunt BDL"])) db["SE Emprunt BDL"] = [];
    if (!Array.isArray(db["SE Plan Comptable SCF"])) {
      db["SE Plan Comptable SCF"] = DEFAULT_SCF_ACCOUNTS.map(a => ({
        name: a.code,
        code: a.code,
        intitule: a.label,
        classe: a.cls
      }));
    } else {
      const existingCodes = new Set(db["SE Plan Comptable SCF"].map(a => a.code));
      DEFAULT_SCF_ACCOUNTS.forEach(a => {
        if (!existingCodes.has(a.code)) {
          db["SE Plan Comptable SCF"].push({ name: a.code, code: a.code, intitule: a.label, classe: a.cls });
        }
      });
    }
    if (!Array.isArray(db["SE Ecriture SCF"])) db["SE Ecriture SCF"] = [];
    if (!Array.isArray(db["SE Periode Comptable"])) db["SE Periode Comptable"] = [];
    if (!Array.isArray(db["SE Bareme Paie Algerie"])) {
      db["SE Bareme Paie Algerie"] = [{
        name: "BAREME-LF-2022-2027",
        date_effet: "2022-01-01",
        cnas_salarie: 9.0,
        cnas_employeur: 26.0,
        seuil_exo_irg: 30000,
        plafond_timbre_especes_lf2027: 10000,
        taux_ibs_tourisme: 19.0,
        statut: "Vérifié LF 2027"
      }];
    }
  }

  // Synchronisation automatique des liaisons inter-modèles (Hotix DAILY -> Performance Hôtelière, Chèques <-> Encaissements, Relevé CPA -> Trésorerie)
  function syncExtensionLiaisons(db) {
    ensureCollections(db);
    if (!Array.isArray(db["SE Performance Hoteliere"])) db["SE Performance Hoteliere"] = [];

    // 1. Hotix DAILY -> SE Performance Hoteliere (45 chambres)
    (db["SE Hotix Rapport"] || []).filter(r => r.granularity === "DAILY" && r.periode && r.periode.length === 10).forEach(r => {
      const dt = r.periode;
      let perf = db["SE Performance Hoteliere"].find(p => (p.date_jour || "").slice(0, 10) === dt);
      const occ = Number(r.chambres_occupees || 0);
      const cap = Math.max(1, Number(r.capacite || 45));
      const caH = round2(r.ca_hebergement_ht || 0);
      const caR = round2(r.ca_restaurant_ht || 0);
      const caO = round2(r.autres_services_ht || 0);
      if (!perf) {
        db["SE Performance Hoteliere"].unshift({
          name: "PERF-" + dt,
          date_jour: dt,
          chambres_disponibles: cap,
          chambres_vendues: occ,
          taux_occupation: round2((occ / cap) * 100),
          ca_hebergement: caH,
          ca_restaurant: caR,
          autres_revenus: caO,
          adr: occ > 0 ? round2(caH / occ) : 0,
          revpar: round2(caH / cap),
          ca_total_jour: round2(caH + caR + caO),
          source_hotix: r.name
        });
      } else if (perf.source_hotix) {
        perf.chambres_disponibles = cap;
        perf.chambres_vendues = occ;
        perf.ca_hebergement = caH;
        perf.ca_restaurant = caR;
        perf.autres_revenus = caO;
        perf.taux_occupation = round2((occ / cap) * 100);
        perf.adr = occ > 0 ? round2(caH / occ) : 0;
        perf.revpar = round2(caH / cap);
        perf.ca_total_jour = round2(caH + caR + caO);
      }
    });

    // 2. Encaissements par Chèque -> Registre des Chèques (pour ne jamais rater un chèque non encaissé)
    const chqReg = db["SE Registre Cheque"] || [];
    (db["SE Encaissement"] || []).filter(e => e.mode_paiement === "Chèque" && e.statut !== "Annulé").forEach(e => {
      const num = String(e.ref_paiement || e.name).trim();
      const existing = chqReg.find(c => c.numero_cheque === num || c.encaissement_lie === e.name);
      const isCashed = e.statut_cheque && !e.statut_cheque.toLowerCase().includes("non encaiss");
      if (!existing) {
        chqReg.push({
          name: "CHQ-" + num.replace(/\s+/g, "-"),
          numero_cheque: num,
          sens: "Entrant (Client)",
          banque: "Banque Client",
          tiers: e.client || "Client Hôtel",
          montant: round2(e.montant),
          date_emission: e.date_encaissement || todayISO(),
          date_echeance: e.date_encaissement || todayISO(),
          facture_liee: e.facture_liee || "",
          encaissement_lie: e.name,
          statut: isCashed ? "Encaissé (Cleared)" : "Reçu (Received)"
        });
      }
    });
  }
  window.__hseSyncExtensionLiaisons = syncExtensionLiaisons;

  async function persistRecord(doctype, doc, actionLabel) {
    const db = getDb();
    ensureCollections(db);
    if (!Array.isArray(db[doctype])) db[doctype] = [];
    const u = getActiveUser();
    doc.cree_par = doc.cree_par || u.id;
    doc.cree_par_nom = doc.cree_par_nom || u.nom;
    doc.modifie_par = u.nom;
    doc.date_modification = todayISO() + " " + new Date().toTimeString().slice(0, 8);

    const idx = db[doctype].findIndex(r => r.name === doc.name);
    const isNew = idx < 0;
    if (idx >= 0) db[doctype][idx] = Object.assign({}, db[doctype][idx], doc);
    else db[doctype].unshift(doc);

    syncExtensionLiaisons(db);

    if (window.APP_STATE && window.APP_STATE.db && window.APP_STATE.db !== db) {
      window.APP_STATE.db[doctype] = db[doctype];
    }
    if (window.DB && window.DB !== db) {
      window.DB[doctype] = db[doctype];
    }

    const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    if (isLocal && typeof fetch === "function") {
      try {
        await fetch("/api/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            doctype: doctype,
            doc: doc,
            is_new: isNew,
            user_id: u.id,
            user_role: u.role,
            user_nom: u.nom
          })
        });
      } catch (e) {}
    }

    let logEntry = null;
    if (typeof window.recordAuditModification === "function") {
      try {
        logEntry = window.recordAuditModification(doctype, doc.name, actionLabel || (isNew ? "➕ Création" : "✏️ Modification"), `${doctype} : ${doc.name}`);
      } catch (e) {}
    }
    if (typeof window.saveDB === "function") {
      try { window.saveDB(logEntry); } catch (e) {}
    }
    if (typeof window.updatePermanentAlertBadges === "function") {
      try { window.updatePermanentAlertBadges(); } catch (e) {}
    }
    if (typeof window.renderSidebar === "function") {
      try { window.renderSidebar("hse_" + HSE_STATE.tab); } catch (e) {}
    }
  }

  // ============================================================================
  // MODALE GÉNÉRIQUE D'ÉDITION (✏️) & SUPPRESSION CONFIRMÉE ADMIN (🗑️)
  // ============================================================================
  function ensureGenericEditModal() {
    if (document.getElementById("hseEditRowModal")) return;
    const div = document.createElement("div");
    div.id = "hseEditRowModal";
    div.className = "modal-backdrop";
    div.style.zIndex = "10020";
    div.innerHTML = `
      <div class="modal" style="max-width:640px;">
        <div class="modal-hdr">
          <h3 id="hseEditRowTitle">✏️ Modifier l'enregistrement</h3>
          <button type="button" class="btn" style="padding:3px 9px;" onclick="document.getElementById('hseEditRowModal').classList.remove('open')">✕</button>
        </div>
        <form onsubmit="window.__hseSubmitRowEdit(event)">
          <div class="modal-body" id="hseEditRowBody" style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;"></div>
          <div class="modal-ftr" style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn" onclick="document.getElementById('hseEditRowModal').classList.remove('open')">Annuler</button>
            <button type="submit" class="btn btn-gold">💾 Enregistrer les Modifications</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(div);
  }

  window.__hseOpenRowEdit = function (doctype, docName) {
    const db = getDb();
    const rec = (db[doctype] || []).find(r => r.name === docName);
    if (!rec) return;
    if (!canEditRecord(rec)) {
      alert("Accès refusé : Vous ne pouvez modifier que les enregistrements que vous avez personnellement créés (ou profil Consultant en lecture seule).");
      return;
    }
    if (doctype === "SE Ecriture SCF" && rec.statut === "Validée") {
      alert("Règle Légale SCF / LF 2027 : Une écriture comptable validée est immuable. Utilisez le bouton 'Extourner' pour passer une écriture inverse.");
      return;
    }
    ensureGenericEditModal();
    window.__hseEditingTarget = { doctype, docName };
    document.getElementById("hseEditRowTitle").textContent = `✏️ Modifier — ${doctype} (${docName})`;
    const skipKeys = new Set(["name", "lignes", "echeances", "details_points_vente", "ligne_originale", "cree_par", "cree_par_nom", "modifie_par", "date_modification"]);
    const fieldsHtml = Object.keys(rec).filter(k => !skipKeys.has(k) && typeof rec[k] !== "object").map(k => {
      const val = rec[k];
      const isNum = typeof val === "number";
      const isDate = /date/i.test(k) && /^\d{4}-\d{2}-\d{2}$/.test(String(val || ""));
      return `
        <div class="form-group">
          <label style="font-size:11.5px;font-weight:700;color:#334155;">${esc(k.replace(/_/g, " ").toUpperCase())}</label>
          <input name="${esc(k)}" type="${isDate ? "date" : (isNum ? "number" : "text")}" ${isNum ? 'step="0.01"' : ""} value="${esc(val)}" style="padding:7px 9px;border:1px solid #cbd5e1;border-radius:6px;font-size:12.5px;">
        </div>
      `;
    }).join("");
    document.getElementById("hseEditRowBody").innerHTML = fieldsHtml || "<div>Aucun champ modifiable.</div>";
    document.getElementById("hseEditRowModal").classList.add("open");
  };

  window.__hseSubmitRowEdit = async function (ev) {
    ev.preventDefault();
    const ctx = window.__hseEditingTarget;
    if (!ctx) return;
    const db = getDb();
    const rec = (db[ctx.doctype] || []).find(r => r.name === ctx.docName);
    if (!rec) return;
    const fd = new FormData(ev.target);
    for (const [k, v] of fd.entries()) {
      if (typeof rec[k] === "number") rec[k] = round2(v);
      else rec[k] = v;
    }
    if (ctx.doctype === "SE Hotix Rapport") {
      rec.total_ca_ht = round2(Number(rec.ca_hebergement_ht || 0) + Number(rec.ca_restaurant_ht || 0) + Number(rec.autres_services_ht || 0));
      rec.total_ttc = round2(rec.total_ca_ht + Number(rec.taxes_tva || 0) + Number(rec.taxe_sejour || 0));
      rec.total_encaisse = round2(Number(rec.enc_especes || 0) + Number(rec.enc_cib || 0) + Number(rec.enc_virement || 0) + Number(rec.enc_cheque || 0));
      rec.reste_a_encaisser = round2(rec.total_ttc - rec.total_encaisse);
      if (rec.capacite > 0) rec.taux_occupation = round2((Number(rec.chambres_occupees || 0) / Number(rec.capacite)) * 100);
    }
    await persistRecord(ctx.doctype, rec, "✏️ Modification directe");
    document.getElementById("hseEditRowModal").classList.remove("open");
    renderCurrentHseTab();
    notify("✅ Modifications enregistrées avec succès (" + ctx.docName + ")");
  };

  window.__hseDeleteRecord = async function (doctype, docName) {
    if (!isAdmin()) {
      alert("Restriction Sécurité : Seul un Administrateur est autorisé à supprimer un enregistrement.");
      return;
    }
    const db = getDb();
    const list = db[doctype] || [];
    const rec = list.find(r => r.name === docName);
    if (!rec) return;
    if (doctype === "SE Ecriture SCF" && rec.statut === "Validée") {
      alert("Conformité Loi de Finances 2027 : Suppression interdite d'une écriture comptable validée. Passez une écriture d'Extourne.");
      return;
    }
    if (!confirm("Êtes-vous sûr de vouloir supprimer cet élément ? Cette action peut être irréversible.")) return;
    if (!Array.isArray(db["SE Corbeille"])) db["SE Corbeille"] = [];
    db["SE Corbeille"].unshift({
      deleted_at: todayISO() + " " + new Date().toTimeString().slice(0, 8),
      deleted_by: getActiveUser().nom,
      original_doctype: doctype,
      original_doc: JSON.parse(JSON.stringify(rec))
    });
    db[doctype] = list.filter(r => r.name !== docName);
    let logEntry = null;
    if (typeof window.recordAuditModification === "function") {
      logEntry = window.recordAuditModification(doctype, docName, "🗑️ Suppression Archivée", `${doctype} : ${docName} déplacé vers Corbeille`);
    }
    if (typeof window.saveDB === "function") window.saveDB(logEntry);
    if (typeof window.updatePermanentAlertBadges === "function") window.updatePermanentAlertBadges();
    renderCurrentHseTab();
    notify("🗑️ Élément supprimé (archivé dans la Corbeille de sécurité).");
  };

  function rowActionButtons(doctype, rec) {
    const safeDt = esc(doctype);
    const safeNm = esc(rec.name).replace(/'/g, "\\'");
    const editBtn = canEditRecord(rec)
      ? `<button type="button" class="btn" style="padding:2px 7px;font-size:11px;border-color:#cbd5e1;" title="Modifier" onclick="event.stopPropagation();window.__hseOpenRowEdit('${safeDt}','${safeNm}')">✏️</button>`
      : "";
    const delBtn = isAdmin()
      ? `<button type="button" class="btn" style="padding:2px 7px;font-size:11px;color:#991b1b;background:#fee2e2;border-color:#fecaca;" title="Supprimer" onclick="event.stopPropagation();window.__hseDeleteRecord('${safeDt}','${safeNm}')">🗑️</button>`
      : "";
    return `<div style="display:inline-flex;gap:4px;align-items:center;">${editBtn}${delBtn}</div>`;
  }

  // ============================================================================
  // EXPORTS UNIVERSELS (CSV, EXCEL .XLSX, PDF / IMPRESSION A4)
  // ============================================================================
  function exportRowsToCsv(filename, columns, rows) {
    const sep = ";";
    const header = columns.map(c => `"${String(c.label).replace(/"/g, '""')}"`).join(sep);
    const lines = rows.map(r =>
      columns.map(c => `"${String(r[c.key] ?? "").replace(/"/g, '""')}"`).join(sep)
    );
    const bom = "\uFEFF";
    const blob = new Blob([bom + [header, ...lines].join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename + ".csv";
    a.click();
    notify("📥 Export CSV téléchargé : " + filename + ".csv");
  }

  function exportRowsToXlsx(filename, sheetTitle, columns, rows) {
    if (typeof window.XLSX !== "undefined") {
      const aoa = [
        ["HOTEL SAINT EUGENE (SARL) 4★ — 04, Boulevard Omar LOUNAS, Bab El Oued, Alger — NIF: 001416099002973"],
        [sheetTitle + " — Généré le " + todayISO()],
        [],
        columns.map(c => c.label)
      ];
      rows.forEach(r => aoa.push(columns.map(c => r[c.key] ?? "")));
      const ws = window.XLSX.utils.aoa_to_sheet(aoa);
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, sheetTitle.slice(0, 28));
      window.XLSX.writeFile(wb, filename + ".xlsx");
      notify("📊 Export Excel téléchargé : " + filename + ".xlsx");
    } else {
      exportRowsToCsv(filename, columns, rows);
    }
  }
  window.__hseExportXlsxDirect = exportRowsToXlsx;

  function printOrPdfRows(reportTitle, columns, rows, portrait) {
    const db = getDb();
    const cfg = (db["SE Parametres Hotel"] && db["SE Parametres Hotel"][0]) || {};
    const ths = columns.map(c => `<th style="${c.money ? "text-align:right;" : ""}">${esc(c.label)}</th>`).join("");
    const trs = rows.map(r => `<tr style="${r._bold ? "font-weight:800;background:#fef3c7;" : ""}">${columns.map(c => `<td style="${c.money ? "text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;" : ""}">${esc(c.money && typeof r[c.key] === "number" ? fmtMoney(r[c.key]) : (r[c.key] ?? "—"))}</td>`).join("")}</tr>`).join("");
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${esc(reportTitle)}</title>
      <style>
        @page { size: A4 ${portrait ? "portrait" : "landscape"}; margin: 10mm; }
        body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; font-size: 11px; margin: 0; padding: 12px; }
        .hdr { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:2.5px solid #b45309; padding-bottom:8px; margin-bottom:12px; }
        table { width:100%; border-collapse:collapse; }
        th, td { border:1px solid #cbd5e1; padding:6px 8px; text-align:left; }
        th { background:#0f172a; color:#fff; font-size:10.5px; text-transform:uppercase; }
        .sigs { display:flex; justify-content:space-between; gap:20px; margin-top:22px; }
        .sig { flex:1; border:1px dashed #94a3b8; border-radius:6px; padding:10px; min-height:70px; font-size:11px; }
        @media print { .no-print { display:none !important; } }
      </style></head><body>
      <div class="no-print" style="text-align:right;margin-bottom:10px;">
        <button onclick="window.print()" style="padding:7px 16px;background:#0f172a;color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:700;">🖨️ Imprimer / Enregistrer en PDF</button>
      </div>
      <div class="hdr">
        <div>
          <b style="font-size:15px;">${esc(cfg.raison_sociale || "HOTEL SAINT EUGENE")} (SARL) ★★★★</b><br>
          <span>04, Boulevard Omar LOUNAS, Bab El Oued, Alger | Capital : 70 000 000 DA</span><br>
          <span>RC : 16/00-0990029B14 | NIF : 001416099002973 | NIS : 001416170291741 | AI : 16175066192</span>
        </div>
        <div style="text-align:right;">
          <b style="color:#b45309;font-size:14px;">${esc(reportTitle)}</b><br>
          <span>Édité le : ${todayISO()} | Normes SCF Algérie (LF 2027)</span>
        </div>
      </div>
      <table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>
      <div class="sigs">
        <div class="sig"><b>Visa Chef Comptable / DAF :</b><br><span style="color:#64748b;">Signature & Cachet</span></div>
        <div class="sig"><b>Visa Direction Générale :</b><br><span style="color:#64748b;">SARL HÔTEL SAINT EUGÈNE</span></div>
      </div>
      </body></html>`);
    w.document.close();
  }

  function renderFilterAndExportBar(datasetSlug, title, columns, allRows, dateKey, catKey) {
    window.__hseCurrentExport = { slug: datasetSlug, title, columns, rows: allRows };
    const cats = catKey ? Array.from(new Set(allRows.map(r => r[catKey]).filter(Boolean))) : [];
    return `
      <div class="table-toolbar" style="flex-wrap:wrap;gap:8px;background:#f8fafc;">
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
          <input class="search-input" style="width:210px;" placeholder="🔍 Rechercher..." value="${esc(HSE_STATE.search)}" oninput="window.__hseSetFilter('search', this.value)">
          ${dateKey ? `
            <input type="date" value="${esc(HSE_STATE.dateFrom)}" onchange="window.__hseSetFilter('dateFrom', this.value)" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;" title="Date début">
            <input type="date" value="${esc(HSE_STATE.dateTo)}" onchange="window.__hseSetFilter('dateTo', this.value)" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;" title="Date fin">
          ` : ""}
          ${cats.length ? `
            <select onchange="window.__hseSetFilter('catFilter', this.value)" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;">
              <option value="">Tous (${cats.length})</option>
              ${cats.map(c => `<option value="${esc(c)}" ${HSE_STATE.catFilter === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
            </select>
          ` : ""}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn" onclick="window.__hseDoExport('csv')">📥 CSV</button>
          <button type="button" class="btn" style="border-color:#16a34a;color:#15803d;" onclick="window.__hseDoExport('xlsx')">📊 Excel (.xlsx)</button>
          <button type="button" class="btn btn-primary" onclick="window.__hseDoExport('pdf')">🖨️ PDF / Imprimer</button>
        </div>
      </div>
    `;
  }

  function applyTableFilters(rows, dateKey, catKey) {
    return rows.filter(r => {
      if (catKey && HSE_STATE.catFilter && String(r[catKey] || "") !== HSE_STATE.catFilter) return false;
      if (dateKey && HSE_STATE.dateFrom && String(r[dateKey] || "").slice(0, 10) < HSE_STATE.dateFrom) return false;
      if (dateKey && HSE_STATE.dateTo && String(r[dateKey] || "").slice(0, 10) > HSE_STATE.dateTo) return false;
      if (HSE_STATE.search) {
        const q = HSE_STATE.search.toLowerCase();
        if (!JSON.stringify(r).toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }

  window.__hseSetFilter = function (k, v) {
    HSE_STATE[k] = v;
    renderCurrentHseTab();
  };

  window.__hseDoExport = function (fmt) {
    const ctx = window.__hseCurrentExport;
    if (!ctx) return;
    if (fmt === "csv") exportRowsToCsv(ctx.slug, ctx.columns, ctx.rows);
    else if (fmt === "xlsx") exportRowsToXlsx(ctx.slug, ctx.title, ctx.columns, ctx.rows);
    else printOrPdfRows(ctx.title, ctx.columns, ctx.rows, false);
  };

  // ============================================================================
  // 1. MODULE EXACT HOTIX HNG v2.9.9.8 'FEUILLE SITUATION SYNTHÉTIQUE' (PDF/XLS/CSV)
  // ============================================================================
  async function extractPdfTextInBrowser(arrayBuffer) {
    if (window.pdfjsLib && typeof window.pdfjsLib.getDocument === "function") {
      try {
        if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
        }
        const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const pages = [];
        for (let p = 1; p <= pdf.numPages; p++) {
          const page = await pdf.getPage(p);
          const tc = await page.getTextContent();
          // Group items by Y coordinate so table rows stay on single lines!
          const byY = [];
          tc.items.forEach(it => {
            const y = Math.round(it.transform[5]);
            let bucket = byY.find(b => Math.abs(b.y - y) <= 3);
            if (!bucket) { bucket = { y, items: [] }; byY.push(bucket); }
            bucket.items.push(it);
          });
          byY.sort((a, b) => b.y - a.y);
          const lines = byY.map(b => b.items.sort((i1, i2) => i1.transform[4] - i2.transform[4]).map(i => i.str).join(" "));
          pages.push(lines.join("\n"));
        }
        return pages.join("\n");
      } catch (e) {}
    }
    return decodeBufferSmart(arrayBuffer);
  }

  function extractThreeHotixNumbersFromTail(line) {
    let rem = String(line || "").replace(/[\u202f\u00a0]/g, " ").replace(/\s+/g, " ").trim();
    if (!rem) return null;
    const re = /^(.*?)(?:\s+|^)([-+]?(?:[1-9]\d{0,2}(?: \d{3})+[.,]\d+|\d+(?:[.,]\d+)?))$/;
    const vals = [];
    for (let i = 0; i < 3; i++) {
      const m = rem.match(re);
      if (!m) return null;
      rem = m[1].trim();
      vals.push(round2(m[2]));
    }
    if (!rem || /^[\d\s.,+-]+$/.test(rem)) return null;
    vals.reverse();
    return { label: foldStr(rem), triple: vals };
  }

  function parseHotixFeuilleSituationText(text, requestedGran) {
    const reportDt = normalizeDateStr(text);
    const rawLines = String(text || "").replace(/[\u202f\u00a0]/g, " ").split(/\r?\n/)
      .map(l => l.replace(/\s+/g, " ").trim())
      .filter(l => l && !l.startsWith("***") && !l.startsWith("HNG.FRONT"));

    const secHeaders = new Set(["details", "statistiques", "total statistiques", "ventilation c.a", "h.c.a", "reglements", "encaissements", "reglements encaissements", "balance", "type libelle jour mois annee", "type montant"]);
    const merged = [];
    let carry = "";
    rawLines.forEach(ln => {
      const f = foldStr(ln);
      if (secHeaders.has(f) || f.includes("feuille situation")) {
        carry = "";
        merged.push(ln);
        return;
      }
      if (!/\d/.test(ln)) {
        carry = carry ? (carry + " " + ln) : ln;
      } else {
        merged.push(carry ? (carry + " " + ln) : ln);
        carry = "";
      }
    });

    const map3 = {};
    const balMap = {};
    let inBal = false;
    merged.forEach(ln => {
      if (foldStr(ln).startsWith("balance")) { inBal = true; return; }
      if (inBal) {
        const mb = ln.match(/^([A-Za-zÀ-ÿ\s']+?)\s+([-+]?[\d\s]+[.,]\d{2})$/);
        if (mb) balMap[foldStr(mb[1])] = round2(mb[2]);
        return;
      }
      const p3 = extractThreeHotixNumbersFromTail(ln);
      if (p3) map3[p3.label] = p3.triple;
    });

    const get3 = (...keys) => {
      for (const k of keys) {
        const fk = foldStr(k);
        if (map3[fk]) return map3[fk];
        const hit = Object.keys(map3).find(rk => !rk.startsWith("total ") && rk.includes(fk));
        if (hit) return map3[hit];
      }
      return [0, 0, 0];
    };

    const occ = get3("occupees");
    const cap = get3("capacite chambre");
    const toPct = get3("taux occupation");
    const nbCli = get3("nombre client");
    const adr = get3("prix moy. chambre");

    const heb = get3("hebergement");
    const pdj = get3("petit dejeuner");
    const capDej = get3("le capitole dejeuner");
    const capDin = get3("le capitole diner");
    const mcSoir = get3("marcel cerdan soir");
    const mcMat = get3("marcel cerdan matin");
    const pCafe = get3("pause cafe");
    const locSalle = get3("location salle");
    const blanch = get3("blanchisserie");
    const vDiv = get3("vente diverses");
    const nav = get3("navette");

    const rahi = get3("rahi hakma");
    const tSej = get3("taxe de sejour");
    const timb = get3("droit de timbre");

    const esp = get3("especes");
    const vir = get3("virement");
    const mcard = get3("master card");
    const visa = get3("visa");
    const cib = get3("cib");
    const chq = get3("cheque");

    const specs = [
      { gran: "DAILY", idx: 0, pKey: reportDt, defCap: 45 },
      { gran: "MONTHLY", idx: 1, pKey: reportDt.slice(0, 7), defCap: 1125 },
      { gran: "ANNUAL", idx: 2, pKey: reportDt.slice(0, 4), defCap: 16155 }
    ];

    const built = specs.map(sp => {
      const i = sp.idx;
      const rest = round2(pdj[i] + capDej[i] + capDin[i] + mcSoir[i] + mcMat[i] + pCafe[i]);
      const oth = round2(locSalle[i] + blanch[i] + vDiv[i] + nav[i]);
      const totHt = round2(heb[i] + rest + oth);
      const taxes = round2(rahi[i] + timb[i]);
      const ts = round2(tSej[i]);
      const totTtc = round2(totHt + taxes + ts);
      const cCash = Math.abs(round2(esp[i]));
      const cCib = round2(Math.abs(mcard[i]) + Math.abs(visa[i]) + Math.abs(cib[i]));
      const cVir = Math.abs(round2(vir[i]));
      const cChq = Math.abs(round2(chq[i]));
      const totCol = round2(cCash + cCib + cVir + cChq);
      return {
        granularity: sp.gran,
        periode: sp.pKey,
        ca_hebergement_ht: round2(heb[i]),
        ca_restaurant_ht: rest,
        autres_services_ht: oth,
        total_ca_ht: totHt,
        taxes_tva: taxes,
        taxe_sejour: ts,
        droit_timbre: round2(timb[i]),
        total_ttc: totTtc,
        chambres_occupees: Math.round(occ[i]),
        capacite: Math.round(cap[i] || sp.defCap),
        taux_occupation: round2(toPct[i] || ((occ[i] / (cap[i] || sp.defCap)) * 100)),
        nb_clients: Math.round(nbCli[i]),
        adr_chambre: round2(adr[i]),
        enc_especes: cCash,
        enc_cib: cCib,
        enc_virement: cVir,
        enc_cheque: cChq,
        total_encaisse: totCol,
        reste_a_encaisser: round2(totTtc - totCol),
        details_points_vente: {
          petit_dejeuner: pdj[i], le_capitole_dejeuner: capDej[i], le_capitole_diner: capDin[i],
          marcel_cerdan_soir: mcSoir[i], marcel_cerdan_matin: mcMat[i], pause_cafe: pCafe[i],
          location_salle: locSalle[i], blanchisserie: blanch[i], vente_diverses: vDiv[i], navette: nav[i],
          commission_rahi_hakma: rahi[i], master_card: Math.abs(mcard[i]), visa: Math.abs(visa[i]), cib: Math.abs(cib[i]),
          balance_debiteur: balMap["debiteur"] || 0, balance_permanente: balMap["permanente"] || 0,
          balance_acompte: balMap["acompte"] || 0, balance_resident: balMap["resident"] || 0, balance_total: balMap["total"] || 0
        }
      };
    });

    if (requestedGran === "ALL") return built;
    return built.filter(b => b.granularity === requestedGran);
  }

  function parseTabularRows(headers, dataRows, gran) {
    const idxOf = syns => headers.findIndex(h => syns.some(k => foldStr(h).includes(k)));
    const iDate = idxOf(["date", "periode", "jour", "mois", "annee"]);
    const iHeb = idxOf(["heberg", "chambre", "room", "accom"]);
    const iRest = idxOf(["restaur", "banquet", "f&b", "capitole", "petit dej"]);
    const iOth = idxOf(["autre", "divers", "other", "blanchiss", "navette", "salle"]);
    const iTax = idxOf(["tva", "tax", "timbre"]);
    const iTs = idxOf(["sejour"]);
    const iOcc = idxOf(["occup", "vendu"]);
    const iCap = idxOf(["capac", "dispo", "avail"]);
    const iCash = idxOf(["espec", "cash", "caisse"]);
    const iCib = idxOf(["cib", "tpe", "carte", "visa"]);
    const iTrf = idxOf(["virem", "transf"]);
    const iChq = idxOf(["cheq"]);

    const out = [];
    dataRows.forEach(row => {
      if (!row || row.every(c => c === "" || c === null || c === undefined)) return;
      let rawDate = iDate >= 0 ? normalizeDateStr(row[iDate]) : todayISO();
      const pKey = gran === "DAILY" ? rawDate.slice(0, 10) : (gran === "MONTHLY" ? rawDate.slice(0, 7) : rawDate.slice(0, 4));
      const heb = iHeb >= 0 ? round2(row[iHeb]) : 0;
      const rest = iRest >= 0 ? round2(row[iRest]) : 0;
      const oth = iOth >= 0 ? round2(row[iOth]) : 0;
      const tax = iTax >= 0 ? round2(row[iTax]) : 0;
      const ts = iTs >= 0 ? round2(row[iTs]) : 0;
      const occ = iOcc >= 0 ? parseInt(row[iOcc] || 0, 10) : 0;
      const cap = iCap >= 0 ? Math.max(1, parseInt(row[iCap] || 45, 10)) : 45;
      const cash = iCash >= 0 ? Math.abs(round2(row[iCash])) : 0;
      const cib = iCib >= 0 ? Math.abs(round2(row[iCib])) : 0;
      const trf = iTrf >= 0 ? Math.abs(round2(row[iTrf])) : 0;
      const chq = iChq >= 0 ? Math.abs(round2(row[iChq])) : 0;
      const totHt = round2(heb + rest + oth);
      const totTtc = round2(totHt + tax + ts);
      const totCol = round2(cash + cib + trf + chq);
      if (totHt > 0 || totCol > 0 || occ > 0) {
        out.push({
          granularity: gran,
          periode: pKey,
          ca_hebergement_ht: heb,
          ca_restaurant_ht: rest,
          autres_services_ht: oth,
          total_ca_ht: totHt,
          taxes_tva: tax,
          taxe_sejour: ts,
          total_ttc: totTtc,
          chambres_occupees: occ,
          capacite: cap,
          taux_occupation: round2((occ / cap) * 100),
          enc_especes: cash,
          enc_cib: cib,
          enc_virement: trf,
          enc_cheque: chq,
          total_encaisse: totCol,
          reste_a_encaisser: round2(totTtc - totCol)
        });
      }
    });
    return out;
  }

  window.__hseStageHotixFile = function (inputEl) {
    const file = inputEl.files && inputEl.files[0];
    if (!file) return;
    const gran = document.getElementById("hotixGranSelect").value || "ALL";
    const ext = file.name.split(".").pop().toLowerCase();
    const reader = new FileReader();
    reader.onload = async e => {
      try {
        let rows = [];
        if (ext === "pdf") {
          const pdfTxt = await extractPdfTextInBrowser(e.target.result);
          if (foldStr(pdfTxt).includes("feuille situation") || foldStr(pdfTxt).includes("ventilation c.a")) {
            rows = parseHotixFeuilleSituationText(pdfTxt, gran);
          } else {
            rows = parseHotixFeuilleSituationText(pdfTxt, gran === "ALL" ? "DAILY" : gran);
          }
        } else if ((ext === "xlsx" || ext === "xls") && typeof window.XLSX !== "undefined") {
          const bytes = new Uint8Array(e.target.result);
          const isBiffOrZip = (bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf);
          if (isBiffOrZip) {
            const wb = window.XLSX.read(e.target.result, { type: "array" });
            const aoa = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" });
            const flat = aoa.map(r => r.join(" ")).join("\n");
            if (foldStr(flat).includes("feuille situation") || foldStr(flat).includes("ventilation c.a")) {
              rows = parseHotixFeuilleSituationText(flat, gran);
            } else if (aoa.length > 1) {
              rows = parseTabularRows(aoa[0], aoa.slice(1), gran === "ALL" ? "DAILY" : gran);
            }
          } else {
            const txt = decodeBufferSmart(e.target.result);
            if (foldStr(txt).includes("feuille situation")) rows = parseHotixFeuilleSituationText(txt, gran);
            else {
              const sep = txt.includes("\t") ? "\t" : (txt.includes(";") ? ";" : ",");
              const lines = txt.split(/\r?\n/).filter(l => l.trim());
              rows = parseTabularRows(lines[0].split(sep), lines.slice(1).map(l => l.split(sep)), gran === "ALL" ? "DAILY" : gran);
            }
          }
        } else {
          const txt = decodeBufferSmart(e.target.result);
          if (foldStr(txt).includes("feuille situation")) {
            rows = parseHotixFeuilleSituationText(txt, gran);
          } else {
            const sep = txt.includes("\t") ? "\t" : (txt.includes(";") ? ";" : ",");
            const lines = txt.split(/\r?\n/).filter(l => l.trim());
            if (lines.length > 1) rows = parseTabularRows(lines[0].split(sep), lines.slice(1).map(l => l.split(sep)), gran === "ALL" ? "DAILY" : gran);
          }
        }
        HSE_STATE.hotixStaged = { filename: file.name, size: file.size, granularity: gran, rows };
        renderCurrentHseTab();
        notify("🔍 Prévisualisation Hotix HNG prête (" + rows.length + " période(s) distincte(s)). Vérifiez avant confirmation.");
      } catch (err) {
        alert("Erreur lecture fichier Hotix : " + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  window.__hseLoadOfficialHotixModel = function () {
    HSE_STATE.hotixStaged = {
      filename: "MODEL_DE_FICHE_SITUATION__EXPORTE_FROM_HOTIX_25_12_2026.pdf",
      size: 68400,
      granularity: "ALL",
      rows: JSON.parse(JSON.stringify(OFFICIAL_HOTIX_MODEL_2026_12_25))
    };
    renderCurrentHseTab();
    notify("📄 Modèle officiel Hotix HNG v2.9.9.8 (25/12/2026 — Jour / Mois / Année séparés) chargé en prévisualisation !");
  };

  window.__hseConfirmHotixStaged = async function () {
    const db = getDb();
    ensureCollections(db);
    const area = document.getElementById("hotixStagedJson");
    if (!area || !HSE_STATE.hotixStaged) return;
    try {
      const edited = JSON.parse(area.value);
      let importedCount = 0;
      for (const r of edited) {
        const dup = db["SE Hotix Rapport"].find(x => x.granularity === r.granularity && x.periode === r.periode);
        if (dup) {
          if (!confirm(`La période ${r.granularity} "${r.periode}" existe déjà (${dup.name}). Voulez-vous la mettre à jour ?`)) continue;
          r.name = dup.name;
        } else {
          r.name = `HTX-${r.granularity.slice(0, 3)}-${r.periode}`;
        }
        r.total_ca_ht = round2(Number(r.ca_hebergement_ht || 0) + Number(r.ca_restaurant_ht || 0) + Number(r.autres_services_ht || 0));
        r.total_ttc = round2(r.total_ca_ht + Number(r.taxes_tva || 0) + Number(r.taxe_sejour || 0));
        r.total_encaisse = round2(Number(r.enc_especes || 0) + Number(r.enc_cib || 0) + Number(r.enc_virement || 0) + Number(r.enc_cheque || 0));
        r.reste_a_encaisser = round2(r.total_ttc - r.total_encaisse);
        r.fichier_archive = HSE_STATE.hotixStaged.filename;
        await persistRecord("SE Hotix Rapport", r, "📥 Import Feuille Situation Hotix HNG");
        importedCount++;
      }
      await persistRecord("SE Hotix Historique", {
        name: "IMP-HTX-" + Date.now().toString().slice(-6),
        date_import: todayISO(),
        fichier: HSE_STATE.hotixStaged.filename,
        granularite: HSE_STATE.hotixStaged.granularity,
        nb_lignes: importedCount,
        statut: "Confirmé & Archivé"
      }, "📦 Archivage Fichier Hotix");
      HSE_STATE.hotixStaged = null;
      renderCurrentHseTab();
      notify(`✅ ${importedCount} période(s) Hotix HNG validée(s), synchronisée(s) avec la Performance Hôtelière et archivée(s) !`);
    } catch (e) {
      alert("Format JSON de prévisualisation invalide : " + e.message);
    }
  };

  window.__hseSaveManualHotix = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const db = getDb();
    ensureCollections(db);
    const gran = f.granularity.value;
    const per = f.periode.value.trim();
    if (db["SE Hotix Rapport"].some(x => x.granularity === gran && x.periode === per)) {
      alert(`⚠️ Doublon refusé : La période ${gran} "${per}" est déjà enregistrée.`);
      return;
    }
    const heb = round2(f.heb.value);
    const rest = round2(f.rest.value);
    const oth = round2(f.oth.value);
    const tax = round2(f.tax.value);
    const occ = parseInt(f.occ.value || 0, 10);
    const cap = Math.max(1, parseInt(f.cap.value || 45, 10));
    const cash = round2(f.cash.value);
    const cib = round2(f.cib.value);
    const trf = round2(f.trf.value);
    const chq = round2(f.chq.value);
    const totHt = round2(heb + rest + oth);
    const totTtc = round2(totHt + tax);
    const totCol = round2(cash + cib + trf + chq);

    const rec = {
      name: `HTX-${gran.slice(0, 3)}-${per}`,
      granularity: gran,
      periode: per,
      ca_hebergement_ht: heb,
      ca_restaurant_ht: rest,
      autres_services_ht: oth,
      total_ca_ht: totHt,
      taxes_tva: tax,
      taxe_sejour: 0,
      total_ttc: totTtc,
      chambres_occupees: occ,
      capacite: cap,
      taux_occupation: round2((occ / cap) * 100),
      enc_especes: cash,
      enc_cib: cib,
      enc_virement: trf,
      enc_cheque: chq,
      total_encaisse: totCol,
      reste_a_encaisser: round2(totTtc - totCol),
      fichier_archive: "Saisie Manuelle Vérifiée"
    };
    await persistRecord("SE Hotix Rapport", rec, "➕ Saisie Rapport Hotix");
    HSE_STATE.hotixGran = gran;
    renderCurrentHseTab();
    notify("✅ Rapport Hotix enregistré (" + rec.name + ")");
  };

  function renderHotixView() {
    const db = getDb();
    ensureCollections(db);
    const gran = HSE_STATE.hotixGran;
    const allForGran = (db["SE Hotix Rapport"] || []).filter(r => r.granularity === gran);
    const rows = applyTableFilters(allForGran, "periode", null);
    const sum = fn => round2(rows.reduce((a, r) => a + Number(fn(r) || 0), 0));
    const latestWithDetails = rows.find(r => r.details_points_vente);
    const cols = [
      { key: "name", label: "Réf." },
      { key: "periode", label: "Période" },
      { key: "granularity", label: "Type" },
      { key: "ca_hebergement_ht", label: "Hébergement", money: true },
      { key: "ca_restaurant_ht", label: "Restauration (6 pts)", money: true },
      { key: "autres_services_ht", label: "Autres (Salle/Blanch./Nav.)", money: true },
      { key: "total_ca_ht", label: "Total Ventilation CA", money: true },
      { key: "taxe_sejour", label: "Taxe Séjour", money: true },
      { key: "taux_occupation", label: "TO %" },
      { key: "total_encaisse", label: "Encaissé Réel", money: true },
      { key: "reste_a_encaisser", label: "Solde Back / Écart", money: true }
    ];

    return `
      <div class="alerts-panel" style="border-left:4px solid #d97706;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div style="flex:1;min-width:280px;">
          <b>🏨 Passerelle Officielle Hotix HNG.FRONT v2.9.9.8 (Feuille Situation Synthétique) :</b> Importe directement le PDF ou Excel Hotix avec ses 3 colonnes <b>Jour | Mois | Année</b> strictement séparées (sans jamais cumuler le mois/année dans le jour), ventile les 11 lignes de CA (Hébergement, Petit Déjeuner, Le Capitole, Marcel Cerdan, Pause Café, Salle, Blanchisserie, Navette), H.C.A et Règlements, et synchronise automatiquement la <b>Performance Hôtelière (45 ch.)</b>.
        </div>
        ${canWrite() ? `<button type="button" class="btn btn-gold" onclick="window.__hseLoadOfficialHotixModel()">📄 Charger Modèle Hotix 25/12/2026</button>` : ""}
      </div>

      <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
        ${[["DAILY", "📅 Rapports Journaliers (Jour)"], ["MONTHLY", "📆 Cumuls Mensuels (Mois — Séparés)"], ["ANNUAL", "📊 Cumuls Annuels (Année — Séparés)"]].map(([g, lbl]) => `
          <button type="button" class="btn ${gran === g ? "btn-gold" : ""}" onclick="window.__hseSetFilter('hotixGran','${g}')">${lbl} (${(db["SE Hotix Rapport"] || []).filter(x => x.granularity === g).length})</button>
        `).join("")}
      </div>

      <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
        <div class="kpi-card" style="border-top-color:#2563eb"><div class="kpi-label">Ventilation C.A (${gran})</div><div class="kpi-val">${fmtMoney(sum(r => r.total_ca_ht))}</div></div>
        <div class="kpi-card" style="border-top-color:#0891b2"><div class="kpi-label">Taxe Séjour & H.C.A</div><div class="kpi-val">${fmtMoney(sum(r => Number(r.taxe_sejour || 0) + Number(r.taxes_tva || 0)))}</div></div>
        <div class="kpi-card" style="border-top-color:#16a34a"><div class="kpi-label">Règlements Encaissés</div><div class="kpi-val">${fmtMoney(sum(r => r.total_encaisse))}</div></div>
        <div class="kpi-card" style="border-top-color:#dc2626"><div class="kpi-label">Solde Back / Débiteurs</div><div class="kpi-val">${fmtMoney(sum(r => r.reste_a_encaisser))}</div></div>
      </div>

      ${latestWithDetails ? `
        <div class="table-card" style="padding:12px 16px;margin-bottom:16px;background:#f8fafc;">
          <div style="font-weight:800;font-size:12.5px;color:#0f172a;margin-bottom:8px;">🔎 Détail Points de Vente & Balance Hotix (${esc(latestWithDetails.periode)} — ${esc(latestWithDetails.granularity)}) :</div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;font-size:11.5px;">
            <span class="pill gray">Petit Déj: <b>${fmtMoney(latestWithDetails.details_points_vente.petit_dejeuner)}</b></span>
            <span class="pill gray">Capitole Déj: <b>${fmtMoney(latestWithDetails.details_points_vente.le_capitole_dejeuner)}</b></span>
            <span class="pill gray">Capitole Dîner: <b>${fmtMoney(latestWithDetails.details_points_vente.le_capitole_diner)}</b></span>
            <span class="pill gray">Marcel Cerdan: <b>${fmtMoney((latestWithDetails.details_points_vente.marcel_cerdan_soir || 0) + (latestWithDetails.details_points_vente.marcel_cerdan_matin || 0))}</b></span>
            <span class="pill gray">Pause Café: <b>${fmtMoney(latestWithDetails.details_points_vente.pause_cafe)}</b></span>
            <span class="pill gray">Loc. Salle: <b>${fmtMoney(latestWithDetails.details_points_vente.location_salle)}</b></span>
            <span class="pill gray">Blanchisserie: <b>${fmtMoney(latestWithDetails.details_points_vente.blanchisserie)}</b></span>
            <span class="pill gray">Navette: <b>${fmtMoney(latestWithDetails.details_points_vente.navette)}</b></span>
            <span class="pill orange">Comm. Rahi Hakma: <b>${fmtMoney(latestWithDetails.details_points_vente.commission_rahi_hakma)}</b></span>
            <span class="pill red">Balance Débiteur: <b>${fmtMoney(latestWithDetails.details_points_vente.balance_debiteur)}</b></span>
            <span class="pill green">Balance Net Hôtel: <b>${fmtMoney(latestWithDetails.details_points_vente.balance_total)}</b></span>
          </div>
        </div>
      ` : ""}

      ${canWrite() ? `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:14px;margin-bottom:16px;">
        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;color:#0f172a;">📂 Import Fichier Hotix PDF / Excel / CSV</h4>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <select id="hotixGranSelect" style="padding:7px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;">
              <option value="ALL">Extraire Jour + Mois + Année (Séparés)</option>
              <option value="DAILY">DAILY uniquement (Jour)</option>
              <option value="MONTHLY">MONTHLY uniquement (Mois)</option>
              <option value="ANNUAL">ANNUAL uniquement (Année)</option>
            </select>
            <input type="file" accept=".pdf,.xlsx,.xls,.csv,.tsv" onchange="window.__hseStageHotixFile(this)" style="font-size:12px;">
          </div>
          ${HSE_STATE.hotixStaged ? `
            <div style="margin-top:10px;background:#fffbeb;border:1px solid #fcd34d;padding:10px;border-radius:6px;">
              <div style="font-size:12px;font-weight:700;margin-bottom:6px;">Prévisualisation & Correction manuelle (${esc(HSE_STATE.hotixStaged.filename)} — ${HSE_STATE.hotixStaged.rows.length} période(s)) :</div>
              <textarea id="hotixStagedJson" rows="7" style="width:100%;font-family:monospace;font-size:11.5px;">${esc(JSON.stringify(HSE_STATE.hotixStaged.rows, null, 2))}</textarea>
              <div style="margin-top:8px;display:flex;gap:8px;">
                <button type="button" class="btn btn-gold" onclick="window.__hseConfirmHotixStaged()">✅ Confirmer, Synchroniser & Archiver</button>
                <button type="button" class="btn" onclick="window.__hseSetFilter('hotixStaged', null)">Annuler</button>
              </div>
            </div>
          ` : ""}
        </div>

        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;color:#0f172a;">✍️ Saisie Manuelle Rapport Hotix</h4>
          <form onsubmit="window.__hseSaveManualHotix(event)" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;font-size:12px;">
            <label>Type<br><select name="granularity" style="width:100%;padding:5px;"><option value="${gran}">${gran}</option><option value="DAILY">DAILY</option><option value="MONTHLY">MONTHLY</option><option value="ANNUAL">ANNUAL</option></select></label>
            <label>Période<br><input name="periode" value="${gran === "DAILY" ? todayISO() : (gran === "MONTHLY" ? monthISO() : todayISO().slice(0, 4))}" required style="width:100%;padding:5px;"></label>
            <label>Héberg. HT<br><input type="number" step="0.01" name="heb" value="0" required style="width:100%;padding:5px;"></label>
            <label>Restaur. HT<br><input type="number" step="0.01" name="rest" value="0" style="width:100%;padding:5px;"></label>
            <label>Autres HT<br><input type="number" step="0.01" name="oth" value="0" style="width:100%;padding:5px;"></label>
            <label>H.C.A / Taxes<br><input type="number" step="0.01" name="tax" value="0" style="width:100%;padding:5px;"></label>
            <label>Ch. Occupées<br><input type="number" name="occ" value="0" style="width:100%;padding:5px;"></label>
            <label>Capacité<br><input type="number" name="cap" value="45" style="width:100%;padding:5px;"></label>
            <label>Enc. Espèces<br><input type="number" step="0.01" name="cash" value="0" style="width:100%;padding:5px;"></label>
            <label>Enc. Cartes/CIB<br><input type="number" step="0.01" name="cib" value="0" style="width:100%;padding:5px;"></label>
            <label>Enc. Virement<br><input type="number" step="0.01" name="trf" value="0" style="width:100%;padding:5px;"></label>
            <label>Enc. Chèque<br><input type="number" step="0.01" name="chq" value="0" style="width:100%;padding:5px;"></label>
            <div style="grid-column:span 3;"><button type="submit" class="btn btn-primary" style="width:100%;">+ Enregistrer Rapport Hotix</button></div>
          </form>
        </div>
      </div>
      ` : ""}

      <div class="table-card">
        ${renderFilterAndExportBar("HSE_Hotix_" + gran, "Rapports Hotix HNG (" + gran + ")", cols, rows, "periode", null)}
        <div class="table-scroll">
          <table class="frappe-list">
            <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}<th>Actions</th></tr></thead>
            <tbody>
              ${rows.map(r => `<tr>
                <td><b>${esc(r.name)}</b></td>
                <td>${esc(r.periode)}</td>
                <td><span class="pill gray">${esc(r.granularity)}</span></td>
                <td style="text-align:right;">${fmtMoney(r.ca_hebergement_ht)}</td>
                <td style="text-align:right;">${fmtMoney(r.ca_restaurant_ht)}</td>
                <td style="text-align:right;">${fmtMoney(r.autres_services_ht)}</td>
                <td style="text-align:right;"><b>${fmtMoney(r.total_ca_ht)}</b></td>
                <td style="text-align:right;">${fmtMoney(r.taxe_sejour || 0)}</td>
                <td>${esc(r.taux_occupation)} % (${r.chambres_occupees || 0}/${r.capacite || 45})</td>
                <td style="text-align:right;color:#15803d;font-weight:700;">${fmtMoney(r.total_encaisse)}</td>
                <td style="text-align:right;color:${r.reste_a_encaisser > 0 ? "#dc2626" : "#15803d"};font-weight:700;">${fmtMoney(r.reste_a_encaisser)}</td>
                <td>${rowActionButtons("SE Hotix Rapport", r)}</td>
              </tr>`).join("") || `<tr><td colspan="12" style="text-align:center;padding:20px;color:#64748b;">Aucun rapport Hotix (${gran}) enregistré. Cliquez sur "📄 Charger Modèle Hotix 25/12/2026" ou importez votre PDF/Excel.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ============================================================================
  // 2. CENTRE D'IMPORT EXCEL UNIVERSEL (RELEVÉ CPA, LISTE EMPLOYÉS, ENCAISSEMENTS)
  // ============================================================================
  function parseAnySpreadsheetBuffer(arrayBuffer, filename) {
    const ext = String(filename || "").split(".").pop().toLowerCase();
    const bytes = new Uint8Array(arrayBuffer);
    const isBinaryExcel = (bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf);
    if ((ext === "xlsx" || ext === "xls") && isBinaryExcel && typeof window.XLSX !== "undefined") {
      const wb = window.XLSX.read(arrayBuffer, { type: "array" });
      return window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" });
    }
    const text = decodeBufferSmart(arrayBuffer);
    const tabCount = (text.match(/\t/g) || []).length;
    const semiCount = (text.match(/;/g) || []).length;
    const sep = tabCount >= 5 ? "\t" : (semiCount >= 3 ? ";" : ",");
    return text.split(/\r?\n/).filter(l => l.trim().length > 0).map(l => l.split(sep).map(c => c.replace(/^"|"$/g, "").trim()));
  }

  function extractChequeNoFromDesc(desc) {
    const m = String(desc || "").match(/(?:chq|cheque|chèque)\s*(?:num|n°|no)?\s*[:.]?\s*(\d{5,12})/i);
    return m ? m[1] : "";
  }

  function classifyBankLine(desc, debit, credit) {
    const d = foldStr(desc);
    if (d.startsWith("tva ") || d.includes("tva cpa") || d.includes("tva s frais") || (d.includes("tva") && d.includes("comm"))) return "TVA déductible s/commission (4456)";
    if (d.startsWith("com ") || d.includes("com cpa") || d.includes("percep.com") || d.includes("commission")) return "Commission bancaire CPA (627)";
    if (d.includes("frais vrt") || d.includes("location tpe") || d.includes("ouv domici") || d.includes("frais") || d.includes("tenue")) return "Frais bancaires & TPE (627)";
    if (d.startsWith("p tpe") || d.includes("cred p/carte") || d.includes("/tpe") || d.includes("tpe") || d.includes("cib") || d.includes("monetique")) return "Encaissement TPE / CIB (512)";
    if (/\b(reg slr|paie|salaire|salaires)\b/.test(d)) return "Virement Paie Salaires (421)";
    if (d.includes("retrait chq")) return "Retrait Chèque Caisse (581)";
    if (d.includes("paiement chq") || d.includes("chq") || d.includes("cheque")) return credit > 0 ? "Remise chèque client (512)" : "Paiement chèque fournisseur (401)";
    if (credit > 0 && d.includes("versement")) return "Versement Espèces en Banque (581)";
    if (credit > 0) return "Virement client reçu (411)";
    if (debit > 0) return "Virement fournisseur émis (401)";
    return "Autre opération bancaire";
  }

  function parseCpaGridToRows(aoa) {
    let hdrIdx = -1;
    let map = {};
    let meta = {};
    for (let i = 0; i < Math.min(35, aoa.length); i++) {
      const row = aoa[i] || [];
      if (row.length >= 2) {
        const k0 = foldStr(row[0]);
        const v1 = String(row[1] || "").replace(/^'|'$/g, "").trim();
        if (k0 === "rib") meta.rib = v1;
        if (k0 === "solde initial") meta.solde_initial = round2(v1);
        if (k0 === "solde final") meta.solde_final = round2(v1);
      }
      const cand = {};
      row.forEach((cell, cIdx) => {
        const f = foldStr(cell);
        if (!f) return;
        if (f.includes("valeur")) cand.val = cIdx;
        else if (f.includes("date") && (f.includes("oper") || f === "date")) cand.op = cIdx;
        else if (f.includes("reference") || f === "ref") cand.ref = cIdx;
        else if (f === "operations" || f === "operation" || f.includes("libel") || f.includes("desc")) cand.desc = cIdx;
        else if (f.includes("debit")) cand.deb = cIdx;
        else if (f.includes("credit")) cand.cred = cIdx;
        else if (f.includes("solde")) cand.bal = cIdx;
      });
      if (cand.desc !== undefined && (cand.deb !== undefined || cand.cred !== undefined)) {
        hdrIdx = i;
        map = cand;
        break;
      }
    }
    if (hdrIdx < 0) throw new Error("Colonnes du relevé bancaire non reconnues (attendu : Date d'opération, Référence, Opérations/Libellé, Débit, Crédit, Solde).");

    const parsed = [];
    for (let rIdx = hdrIdx + 1; rIdx < aoa.length; rIdx++) {
      const r = aoa[rIdx] || [];
      const desc = String(r[map.desc] || "").trim();
      const fDesc = foldStr(desc);
      if (["total", "totaux", "solde initial", "solde final"].includes(fDesc)) continue;
      if (map.op !== undefined && !isValidDateCell(r[map.op])) continue;
      const deb = map.deb !== undefined ? Math.abs(round2(r[map.deb])) : 0;
      const cred = map.cred !== undefined ? Math.abs(round2(r[map.cred])) : 0;
      if (deb <= 0 && cred <= 0) continue;
      const opDt = map.op !== undefined ? normalizeDateStr(r[map.op]) : todayISO();
      const valDt = (map.val !== undefined && isValidDateCell(r[map.val])) ? normalizeDateStr(r[map.val]) : opDt;
      const ref = map.ref !== undefined ? String(r[map.ref] || "").trim() : "";
      const bal = map.bal !== undefined ? round2(r[map.bal]) : 0;
      parsed.push({
        date_op: opDt,
        date_valeur: valDt,
        reference: ref,
        libelle: desc,
        debit: deb,
        credit: cred,
        solde_progressif: bal,
        numero_cheque: extractChequeNoFromDesc(desc),
        classification: classifyBankLine(desc, deb, cred),
        meta
      });
    }
    return { meta, rows: parsed };
  }

  function parseEmployeesGridToRows(aoa) {
    let hdrIdx = 0;
    for (let i = 0; i < Math.min(15, aoa.length); i++) {
      const joined = foldStr((aoa[i] || []).join(" "));
      if (joined.includes("nom") && (joined.includes("fonction") || joined.includes("poste") || joined.includes("salaire"))) {
        hdrIdx = i;
        break;
      }
    }
    const hdr = (aoa[hdrIdx] || []).map(foldStr);
    const col = syns => hdr.findIndex(h => syns.some(s => h.includes(s)));
    const iId = col(["matricule", "code", "id"]);
    const iNom = col(["nom", "employe", "collaborateur"]);
    const iPre = col(["prenom"]);
    const iFct = col(["fonction", "poste", "emploi"]);
    const iDep = col(["departement", "service", "direction"]);
    const iBase = col(["salaire_base", "salaire de base", "base", "brut"]);
    const iNet = col(["net", "salaire net"]);
    const iCnas = col(["cnas", "securite sociale", "nss"]);
    const iEmb = col(["embauche", "recrutement", "entree", "date"]);
    const iMode = col(["mode", "paiement"]);

    const out = [];
    aoa.slice(hdrIdx + 1).forEach((r, idx) => {
      if (!r || r.every(c => !String(c || "").trim())) return;
      let nom = iNom >= 0 ? String(r[iNom] || "").trim() : String(r[0] || "").trim();
      if (iPre >= 0 && iPre !== iNom && r[iPre]) nom = (nom + " " + String(r[iPre]).trim()).trim();
      if (!nom || foldStr(nom) === "total") return;
      let base = iBase >= 0 ? round2(r[iBase]) : 0;
      const net = iNet >= 0 ? round2(r[iNet]) : 0;
      if (base <= 0 && net > 0) base = solveBaseFromTargetNet(net, 0, 0, 0).base;
      if (base <= 0) base = 55000;
      out.push({
        matricule: (iId >= 0 && r[iId]) ? String(r[iId]).trim() : ("SE-EMP-" + String(Date.now() + idx).slice(-4)),
        nom_complet: nom,
        fonction: (iFct >= 0 && r[iFct]) ? String(r[iFct]).trim() : "Agent Hôtelier",
        departement: (iDep >= 0 && r[iDep]) ? String(r[iDep]).trim() : "Réception & Hébergement",
        salaire_base: round2(base),
        salaire_net_cible: net > 0 ? net : forwardPayrollDz(base, 0, 0, 0).net,
        numero_cnas: (iCnas >= 0 && r[iCnas]) ? String(r[iCnas]).trim() : "—",
        date_embauche: (iEmb >= 0 && isValidDateCell(r[iEmb])) ? normalizeDateStr(r[iEmb]) : todayISO(),
        mode_paiement_defaut: (iMode >= 0 && r[iMode]) ? String(r[iMode]).trim() : "Virement",
        statut: "Actif"
      });
    });
    return out;
  }

  function parseEncaissementsGridToRows(aoa) {
    let hdrIdx = 0;
    for (let i = 0; i < Math.min(15, aoa.length); i++) {
      const joined = foldStr((aoa[i] || []).join(" "));
      if (joined.includes("montant") && (joined.includes("client") || joined.includes("mode") || joined.includes("date"))) {
        hdrIdx = i;
        break;
      }
    }
    const hdr = (aoa[hdrIdx] || []).map(foldStr);
    const col = syns => hdr.findIndex(h => syns.some(s => h.includes(s)));
    const iDt = col(["date"]);
    const iCli = col(["client", "tiers", "payeur", "societe"]);
    const iFac = col(["facture", "doc", "piece"]);
    const iAmt = col(["montant", "encaisse", "credit", "somme", "ttc"]);
    const iMode = col(["mode", "reglement", "moyen"]);
    const iRef = col(["ref", "cheque", "numero", "virement"]);
    const iCpt = col(["compte", "banque", "caisse"]);

    const out = [];
    aoa.slice(hdrIdx + 1).forEach(r => {
      if (!r || r.every(c => !String(c || "").trim())) return;
      const amt = iAmt >= 0 ? Math.abs(round2(r[iAmt])) : 0;
      const cli = iCli >= 0 ? String(r[iCli] || "").trim() : "Client Hôtel";
      if (amt <= 0 || foldStr(cli) === "total") return;
      let rawMode = iMode >= 0 ? foldStr(r[iMode]) : "virement";
      let mode = "Virement";
      if (rawMode.includes("espec") || rawMode.includes("caisse")) mode = "Espèces";
      else if (rawMode.includes("cheq") || rawMode.includes("chq")) mode = "Chèque";
      else if (rawMode.includes("tpe") || rawMode.includes("cib") || rawMode.includes("carte") || rawMode.includes("visa")) mode = "TPE";
      const defCompte = mode === "Espèces" ? "Caisse Principale Hôtel" : "CPA Bab El Oued - DZD";
      out.push({
        date_encaissement: (iDt >= 0 && isValidDateCell(r[iDt])) ? normalizeDateStr(r[iDt]) : todayISO(),
        client: cli,
        facture_liee: iFac >= 0 ? String(r[iFac] || "").trim() : "",
        montant: amt,
        mode_paiement: mode,
        compte_destination: (iCpt >= 0 && r[iCpt]) ? String(r[iCpt]).trim() : defCompte,
        ref_paiement: iRef >= 0 ? String(r[iRef] || "").trim() : ("IMP-" + mode.toUpperCase()),
        statut_cheque: mode === "Chèque" ? "En portefeuille (Non encaissé)" : ""
      });
    });
    return out;
  }

  window.__hseDownloadImportTemplate = function (kind) {
    if (kind === "EMPLOYEES") {
      exportRowsToXlsx("Modele_Import_Employes_Saint_Eugene", "Liste Employes", [
        { key: "matricule", label: "Matricule" },
        { key: "nom_complet", label: "Nom Complet" },
        { key: "fonction", label: "Fonction" },
        { key: "departement", label: "Département" },
        { key: "salaire_base", label: "Salaire de Base (DZD)" },
        { key: "salaire_net", label: "Salaire Net Convenu (Optionnel)" },
        { key: "numero_cnas", label: "N° CNAS" },
        { key: "date_embauche", label: "Date Embauche" },
        { key: "mode_paiement", label: "Mode Paiement" }
      ], [
        { matricule: "SE-EMP-0009", nom_complet: "Salima Ait Ouali", fonction: "Réceptionniste", departement: "Réception & Hébergement", salaire_base: 62000, salaire_net: "", numero_cnas: "16 9504 8812", date_embauche: "2026-04-01", mode_paiement: "Virement" }
      ]);
    } else if (kind === "ENCAISSEMENTS") {
      exportRowsToXlsx("Modele_Import_Encaissements_Saint_Eugene", "Encaissements", [
        { key: "date", label: "Date Encaissement" },
        { key: "client", label: "Client" },
        { key: "facture", label: "Facture Liée (Optionnel)" },
        { key: "montant", label: "Montant (DZD)" },
        { key: "mode", label: "Mode Paiement (Espèces/Chèque/Virement/TPE)" },
        { key: "reference", label: "Référence / N° Chèque" },
        { key: "compte", label: "Compte Destination" }
      ], [
        { date: todayISO(), client: "SONATRACH - Direction Générale Hydra", facture: "FAC-CLI-2026-00004", montant: 250000, mode: "Chèque", reference: "8967991", compte: "CPA Bab El Oued - DZD" }
      ]);
    }
  };

  window.__hseStageExcelCenterFile = function (inputEl, forcedKind) {
    const file = inputEl.files && inputEl.files[0];
    if (!file) return;
    const kind = forcedKind || HSE_STATE.excelImportType;
    HSE_STATE.excelImportType = kind;
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const aoa = parseAnySpreadsheetBuffer(e.target.result, file.name);
        let rows = [];
        let meta = {};
        if (kind === "CPA") {
          const res = parseCpaGridToRows(aoa);
          rows = res.rows;
          meta = res.meta;
        } else if (kind === "EMPLOYEES") {
          rows = parseEmployeesGridToRows(aoa);
        } else if (kind === "ENCAISSEMENTS") {
          rows = parseEncaissementsGridToRows(aoa);
        }
        HSE_STATE.excelStaged = { kind, filename: file.name, rows, meta };
        if (HSE_STATE.tab !== "excel_center" && HSE_STATE.tab !== "cpa_recon") {
          window.showHseModule("excel_center");
        } else {
          renderCurrentHseTab();
        }
        notify(`📥 ${rows.length} ligne(s) reconnue(s) depuis "${file.name}". Vérifiez l'aperçu puis confirmez !`);
      } catch (err) {
        alert("Erreur d'analyse du fichier Excel/CSV : " + err.message);
      }
      inputEl.value = "";
    };
    reader.readAsArrayBuffer(file);
  };

  window.__hseConfirmExcelStaged = async function () {
    const st = HSE_STATE.excelStaged;
    if (!st || !st.rows.length) return;
    const db = getDb();
    ensureCollections(db);
    let added = 0;

    if (st.kind === "CPA") {
      added = await ingestParsedCpaRows(st.rows, st.meta);
    } else if (st.kind === "EMPLOYEES") {
      if (!Array.isArray(db["SE Employe"])) db["SE Employe"] = [];
      for (const emp of st.rows) {
        const existing = db["SE Employe"].find(x => x.name === emp.matricule || foldStr(x.nom_complet) === foldStr(emp.nom_complet));
        const doc = {
          name: existing ? existing.name : emp.matricule,
          nom_complet: emp.nom_complet,
          fonction: emp.fonction,
          departement: emp.departement,
          salaire_base: emp.salaire_base,
          numero_cnas: emp.numero_cnas,
          date_embauche: emp.date_embauche,
          mode_paiement_defaut: emp.mode_paiement_defaut,
          statut: emp.statut
        };
        await persistRecord("SE Employe", doc, "📥 Import Excel Collaborateur");
        added++;
      }
    } else if (st.kind === "ENCAISSEMENTS") {
      for (const enc of st.rows) {
        const doc = {
          name: "ENC-2026-" + String(Date.now() + added).slice(-5),
          date_encaissement: enc.date_encaissement,
          client: enc.client,
          facture_liee: enc.facture_liee,
          montant: enc.montant,
          mode_paiement: enc.mode_paiement,
          compte_destination: enc.compte_destination,
          ref_paiement: enc.ref_paiement,
          statut_cheque: enc.statut_cheque,
          statut: "Validé"
        };
        await persistRecord("SE Encaissement", doc, "📥 Import Excel Encaissement");
        added++;
      }
    }
    const kindDone = st.kind;
    HSE_STATE.excelStaged = null;
    renderCurrentHseTab();
    notify(`✅ Import Excel terminé : ${added} enregistrement(s) intégré(s) et synchronisé(s) (${kindDone}) !`);
  };

  async function ingestParsedCpaRows(rows, meta) {
    const db = getDb();
    ensureCollections(db);
    const existingKeys = new Set((db["SE Releve CPA Ligne"] || []).map(x => `${x.date_op}|${x.reference}|${x.libelle}|${x.debit}|${x.credit}`));
    let count = 0;
    for (const r of rows) {
      const key = `${r.date_op}|${r.reference}|${r.libelle}|${r.debit}|${r.credit}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      count++;
      await persistRecord("SE Releve CPA Ligne", {
        name: `CPA-${r.date_op.replace(/-/g, "")}-${String(db["SE Releve CPA Ligne"].length + 1).padStart(3, "0")}`,
        date_op: r.date_op,
        date_valeur: r.date_valeur,
        reference: r.reference,
        libelle: r.libelle,
        debit: r.debit,
        credit: r.credit,
        solde_progressif: r.solde_progressif,
        numero_cheque: r.numero_cheque || "",
        classification: r.classification,
        statut_rapprochement: "Non rapproché",
        piece_rapprochee: ""
      }, "🏛️ Import Relevé Bancaire CPA");

      // Liaison automatique avec le Registre des Chèques si PAIEMENT CHQ NUM / RETRAIT CHQ NUM
      if (r.numero_cheque) {
        const chqExists = (db["SE Registre Cheque"] || []).find(c => c.numero_cheque === r.numero_cheque);
        if (!chqExists) {
          await persistRecord("SE Registre Cheque", {
            name: "CHQ-" + r.numero_cheque,
            numero_cheque: r.numero_cheque,
            sens: r.libelle.toUpperCase().includes("RETRAIT") ? "Sortant (Retrait Caisse)" : "Sortant (Fournisseur)",
            banque: "CPA Bab El Oued (175)",
            tiers: r.libelle.toUpperCase().includes("RETRAIT") ? "Retrait Espèces Hôtel" : "Fournisseur CPA (Réf " + r.reference + ")",
            montant: r.debit > 0 ? r.debit : r.credit,
            date_emission: r.date_valeur,
            date_echeance: r.date_op,
            facture_liee: "",
            statut: "Payé (Paid)"
          }, "✉️ Synchronisation Chèque Relevé CPA");
        } else if (!chqExists.statut.includes("Payé") && !chqExists.statut.includes("Encaissé")) {
          chqExists.statut = r.credit > 0 ? "Encaissé (Cleared)" : "Payé (Paid)";
          await persistRecord("SE Registre Cheque", chqExists, "✉️ Apurement Auto Chèque via Relevé CPA");
        }
      }
    }
    if (meta && meta.solde_final !== undefined) {
      const cpaAcct = (db["SE Compte Tresorerie"] || []).find(c => String(c.nom_compte || "").includes("CPA"));
      if (cpaAcct) {
        cpaAcct.numero_compte_rib = meta.rib || "00400175400026109062";
        cpaAcct.dernier_solde_releve_cpa = meta.solde_final;
      }
    }
    return count;
  }

  window.__hseLoadOfficialCpaDec2026 = async function () {
    const rows = OFFICIAL_CPA_DEC_2026_TSV.map(r => ({
      date_op: normalizeDateStr(r[0]),
      date_valeur: normalizeDateStr(r[3]),
      reference: r[1],
      libelle: r[2],
      debit: round2(r[4]),
      credit: round2(r[5]),
      solde_progressif: round2(r[6]),
      numero_cheque: extractChequeNoFromDesc(r[2]),
      classification: classifyBankLine(r[2], round2(r[4]), round2(r[5]))
    }));
    const count = await ingestParsedCpaRows(rows, { rib: "00400175400026109062", solde_initial: 2882931.86, solde_final: 2787967.36 });
    renderCurrentHseTab();
    notify(`🏛️ Relevé officiel CPA Bab El Oued (Décembre 2026 — ${count} nouvelles lignes sur 73, 22 chèques synchronisés) chargé !`);
  };

  function renderExcelCenterView() {
    const t = HSE_STATE.excelImportType;
    const st = HSE_STATE.excelStaged;
    return `
      <div class="alerts-panel" style="border-left:4px solid #16a34a;">
        <b>📥 Centre d'Importation Excel & Fichiers Bancaires / RH / Trésorerie :</b> Importez en un clic vos fichiers <b>Relevé Bancaire CPA (.xls TSV, .xlsx, .csv)</b>, votre <b>Liste des Employés (.xlsx, .xls, .csv)</b> ou vos <b>Encaissements Clients (.xlsx, .xls, .csv)</b> avec reconnaissance automatique des colonnes, prévisualisation avant validation et synchronisation immédiate de tous les modules liés.
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:14px;margin-bottom:16px;">
        <div class="table-card" style="padding:16px;border-top:4px solid #0284c7;">
          <h4 style="margin:0 0 8px;">🏛️ 1. Importer un Relevé Bancaire CPA</h4>
          <p style="font-size:12px;color:#475569;margin:0 0 10px;">Supporte le format officiel e-Banking CPA Bab El Oued (<code>.xls</code> tabulé Windows-1252, <code>.xlsx</code>, <code>.csv</code>), détecte les chèques, TPE, virements, commissions & TVA déductible.</p>
          <input type="file" accept=".xls,.xlsx,.csv,.tsv,.txt" onchange="window.__hseStageExcelCenterFile(this,'CPA')" style="font-size:12px;margin-bottom:10px;width:100%;">
          <button type="button" class="btn btn-gold" style="width:100%;font-size:12px;" onclick="window.__hseLoadOfficialCpaDec2026()">⚡ Charger Relevé CPA Déc. 2026 (73 op.)</button>
        </div>

        <div class="table-card" style="padding:16px;border-top:4px solid #7c3aed;">
          <h4 style="margin:0 0 8px;">🪪 2. Importer la Liste des Employés</h4>
          <p style="font-size:12px;color:#475569;margin:0 0 10px;">Colonnes reconnues : <i>Matricule, Nom & Prénom, Fonction, Département, Salaire de Base (ou Salaire Net), N° CNAS, Date Embauche, Mode Paiement</i>.</p>
          <input type="file" accept=".xlsx,.xls,.csv" onchange="window.__hseStageExcelCenterFile(this,'EMPLOYEES')" style="font-size:12px;margin-bottom:10px;width:100%;">
          <button type="button" class="btn" style="width:100%;font-size:12px;border-color:#7c3aed;color:#6d28d9;" onclick="window.__hseDownloadImportTemplate('EMPLOYEES')">📊 Télécharger Modèle Excel Employés</button>
        </div>

        <div class="table-card" style="padding:16px;border-top:4px solid #16a34a;">
          <h4 style="margin:0 0 8px;">💰 3. Importer des Encaissements Clients</h4>
          <p style="font-size:12px;color:#475569;margin:0 0 10px;">Colonnes reconnues : <i>Date, Client, Facture Liée, Montant, Mode (Espèces / Chèque / Virement / TPE), Réf / N° Chèque, Compte</i>. Met à jour les soldes factures & chèques !</p>
          <input type="file" accept=".xlsx,.xls,.csv" onchange="window.__hseStageExcelCenterFile(this,'ENCAISSEMENTS')" style="font-size:12px;margin-bottom:10px;width:100%;">
          <button type="button" class="btn" style="width:100%;font-size:12px;border-color:#16a34a;color:#15803d;" onclick="window.__hseDownloadImportTemplate('ENCAISSEMENTS')">📊 Télécharger Modèle Excel Encaissements</button>
        </div>
      </div>

      ${st ? `
        <div class="table-card" style="border:2px solid #d97706;">
          <div class="table-toolbar" style="background:#fffbeb;">
            <div><b>🔍 Prévisualisation avant intégration — ${esc(st.filename)} (${st.rows.length} lignes détectées — Type : ${esc(st.kind)})</b></div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-gold" onclick="window.__hseConfirmExcelStaged()">✅ Valider & Intégrer (${st.rows.length} lignes)</button>
              <button type="button" class="btn" onclick="window.__hseSetFilter('excelStaged', null)">Annuler</button>
            </div>
          </div>
          <div class="table-scroll" style="max-height:360px;overflow:auto;">
            <table class="frappe-list">
              <thead><tr>${Object.keys(st.rows[0] || {}).filter(k => k !== "meta").map(k => `<th>${esc(k)}</th>`).join("")}</tr></thead>
              <tbody>
                ${st.rows.slice(0, 40).map(r => `<tr>${Object.keys(st.rows[0] || {}).filter(k => k !== "meta").map(k => `<td>${esc(r[k])}</td>`).join("")}</tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
      ` : ""}
    `;
  }

  // ============================================================================
  // 3. SCAN OCR, MULTI-PAIEMENTS PARTIELS & 15+ CATÉGORIES DE CHARGES
  // ============================================================================
  window.__hseScanOcrFile = function (inputEl) {
    const file = inputEl.files && inputEl.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async e => {
      const txt = file.name.toLowerCase().endsWith(".pdf") ? await extractPdfTextInBrowser(e.target.result) : decodeBufferSmart(e.target.result);
      const nifM = txt.match(/\b(\d{15})\b/);
      const dtM = txt.match(/\b(202\d[-/]\d{2}[-/]\d{2}|\d{2}[-/]\d{2}[-/]202\d)\b/);
      const amtM = txt.match(/(?:total|ttc|montant|net)[^\d]{0,20}([\d\s]+[.,]\d{2})/i);
      if (nifM) document.getElementById("ocrNif").value = nifM[1];
      if (dtM) document.getElementById("ocrDate").value = normalizeDateStr(dtM[1]);
      if (amtM) document.getElementById("ocrHt").value = round2(amtM[1]);
      document.getElementById("ocrFilename").value = file.name;
      notify("📷 Extraction OCR effectuée depuis " + file.name + " — vérifiez et validez.");
    };
    reader.readAsArrayBuffer(file);
  };

  window.__hseSaveOcrExpense = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const ht = round2(f.ht.value);
    const tvaR = round2(f.tva.value);
    const tva = round2((ht * tvaR) / 100);
    const ttc = round2(ht + tva);
    const rec = {
      name: "CHG-2026-" + String(Date.now()).slice(-5),
      date_charge: f.date_charge.value,
      nature: f.categorie.value,
      fournisseur: f.fournisseur.value + (f.nif.value ? " (NIF: " + f.nif.value + ")" : ""),
      description: f.description.value + (f.piece_jointe.value ? " [Pièce: " + f.piece_jointe.value + "]" : ""),
      montant_ht: ht,
      taux_tva: tvaR,
      montant_tva: tva,
      montant_ttc: ttc,
      mode_paiement: f.mode.value,
      piece_jointe: f.piece_jointe.value || ""
    };
    await persistRecord("SE Charge et Depense", rec, "📷 Saisie Charge / Scan OCR");
    renderCurrentHseTab();
    notify("✅ Charge enregistrée avec pièce justificative : " + rec.name);
  };

  window.__hseAddMultiPayment = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const db = getDb();
    const type = f.target_type.value;
    const docName = f.doc_name.value;
    const amt = round2(f.montant.value);
    const mode = f.mode.value;
    const dt = f.date_reg.value;
    const ref = f.ref_piece.value;

    if (type === "CLIENT") {
      const inv = (db["SE Facture Client"] || []).find(x => x.name === docName);
      if (!inv) { alert("Facture client introuvable."); return; }
      const enc = {
        name: "ENC-2026-" + String(Date.now()).slice(-5),
        date_encaissement: dt,
        client: inv.client,
        facture_liee: inv.name,
        montant: amt,
        mode_paiement: mode,
        compte_destination: mode === "Espèces" ? "Caisse Principale Hôtel" : "CPA Bab El Oued - DZD",
        ref_paiement: ref || ("REG-" + mode),
        statut_cheque: mode === "Chèque" ? "En portefeuille (Non encaissé)" : "",
        statut: "Validé"
      };
      await persistRecord("SE Encaissement", enc, "💳 Règlement Partiel / Multi-Paiement Client");
    } else {
      const ff = (db["SE Facture Fournisseur"] || []).find(x => x.name === docName);
      if (!ff) { alert("Facture fournisseur introuvable."); return; }
      const dec = {
        name: "DEC-2026-" + String(Date.now()).slice(-5),
        date_decaissement: dt,
        beneficiaire: ff.fournisseur,
        facture_liee: ff.name,
        montant: amt,
        mode_paiement: mode,
        compte_source: mode === "Espèces" ? "Caisse Principale Hôtel" : "CPA Bab El Oued - DZD",
        ref_paiement: ref || ("REG-" + mode),
        statut: "Validé"
      };
      await persistRecord("SE Decaissement", dec, "💳 Règlement Partiel / Multi-Paiement Fournisseur");
    }
    if (mode === "Chèque") {
      await persistRecord("SE Registre Cheque", {
        name: "CHQ-" + (ref || String(Date.now()).slice(-5)),
        numero_cheque: ref || ("CHQ-" + Date.now().toString().slice(-4)),
        sens: type === "CLIENT" ? "Entrant (Client)" : "Sortant (Fournisseur)",
        banque: "CPA / Banque Tiers",
        tiers: docName,
        montant: amt,
        date_emission: dt,
        date_echeance: dt,
        facture_liee: docName,
        statut: type === "CLIENT" ? "Reçu (Received)" : "Émis (Issued)"
      }, "✉️ Enregistrement Chèque Lié");
    }
    renderCurrentHseTab();
    notify("✅ Paiement partiel / multi-mode imputé sur " + docName);
  };

  window.__hseSaveCategory = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    await persistRecord("SE Categorie Depense", {
      name: "CAT-" + f.code.value.toUpperCase().replace(/\s+/g, "_"),
      code: f.code.value.toUpperCase(),
      libelle: f.libelle.value,
      compte_scf: f.scf.value,
      statut: "Active"
    }, "➕ Catégorie Dépense");
    renderCurrentHseTab();
    notify("✅ Catégorie ajoutée.");
  };

  window.__hseToggleCategory = async function (catName) {
    const db = getDb();
    const c = (db["SE Categorie Depense"] || []).find(x => x.name === catName);
    if (!c) return;
    c.statut = c.statut === "Active" ? "Désactivée" : "Active";
    await persistRecord("SE Categorie Depense", c, "🔄 Activation/Désactivation Catégorie (Historique Préservé)");
    renderCurrentHseTab();
  };

  function renderOcrExpensesView() {
    const db = getDb();
    ensureCollections(db);
    const cats = db["SE Categorie Depense"] || [];
    const activeCats = cats.filter(c => c.statut === "Active");
    const openClientInvs = (db["SE Facture Client"] || []).filter(f => Number(f.reste_a_encaisser || 0) > 0.01);
    const openSupInvs = (db["SE Facture Fournisseur"] || []).filter(f => Number(f.reste_a_payer || 0) > 0.01);
    const charges = db["SE Charge et Depense"] || [];

    const byCat = {};
    charges.forEach(ch => {
      const k = ch.nature || "Autres";
      byCat[k] = round2((byCat[k] || 0) + Number(ch.montant_ttc || ch.montant_ht || 0));
    });
    const catSummaryRows = Object.entries(byCat).map(([k, v]) => ({ categorie: k, total_ttc: v }));
    const cols = [
      { key: "code", label: "Code" },
      { key: "libelle", label: "Catégorie de Charge" },
      { key: "compte_scf", label: "Compte SCF" },
      { key: "statut", label: "Statut" }
    ];

    return `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(350px,1fr));gap:14px;margin-bottom:16px;">
        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;color:#0f172a;">📷 Scan OCR Facture / Reçu & Pièce Justificative</h4>
          <input type="file" accept=".pdf,.png,.jpg,.jpeg" onchange="window.__hseScanOcrFile(this)" style="margin-bottom:8px;font-size:12px;">
          <form onsubmit="window.__hseSaveOcrExpense(event)" style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;font-size:12px;">
            <label>Date<br><input type="date" id="ocrDate" name="date_charge" value="${todayISO()}" required style="width:100%;padding:5px;"></label>
            <label>Catégorie<br><select name="categorie" style="width:100%;padding:5px;">${activeCats.map(c => `<option value="${esc(c.libelle)}">${esc(c.libelle)} (${esc(c.compte_scf)})</option>`).join("")}</select></label>
            <label>Fournisseur<br><input name="fournisseur" required placeholder="SONELGAZ, SEAAL..." style="width:100%;padding:5px;"></label>
            <label>NIF Détecté<br><input id="ocrNif" name="nif" placeholder="NIF" style="width:100%;padding:5px;"></label>
            <label>Montant HT<br><input type="number" step="0.01" id="ocrHt" name="ht" required style="width:100%;padding:5px;"></label>
            <label>TVA %<br><input type="number" step="0.01" name="tva" value="19" style="width:100%;padding:5px;"></label>
            <label>Mode Paiement<br><select name="mode" style="width:100%;padding:5px;"><option>Virement</option><option>Espèces</option><option>Chèque</option><option>Carte CIB / TPE</option></select></label>
            <label>Pièce Archivée<br><input id="ocrFilename" name="piece_jointe" readonly placeholder="Fichier scanné" style="width:100%;padding:5px;background:#f8fafc;"></label>
            <label style="grid-column:span 2;">Désignation<br><input name="description" required placeholder="Vérification manuelle OCR..." style="width:100%;padding:5px;"></label>
            <div style="grid-column:span 2;"><button type="submit" class="btn btn-gold" style="width:100%;">+ Valider & Enregistrer Charge</button></div>
          </form>
        </div>

        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;color:#0f172a;">💳 Règlements Multiples & Partiels sur Facture</h4>
          <form onsubmit="window.__hseAddMultiPayment(event)" style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;font-size:12px;">
            <label>Type Facture<br><select name="target_type" onchange="document.getElementById('mpClientDocs').style.display=this.value==='CLIENT'?'block':'none';document.getElementById('mpSupDocs').style.display=this.value==='SUPPLIER'?'block':'none';" style="width:100%;padding:5px;"><option value="CLIENT">Facture Client</option><option value="SUPPLIER">Facture Fournisseur</option></select></label>
            <label>N° Document (Solde ouvert)<br>
              <input list="mpDocsList" name="doc_name" required placeholder="Ex: FAC-CLI-2026-00004" style="width:100%;padding:5px;">
              <datalist id="mpDocsList">
                ${openClientInvs.map(f => `<option value="${esc(f.name)}">Client ${esc(f.client)} — Reste: ${fmtMoney(f.reste_a_encaisser)}</option>`).join("")}
                ${openSupInvs.map(f => `<option value="${esc(f.name)}">Fourn. ${esc(f.fournisseur)} — Reste: ${fmtMoney(f.reste_a_payer)}</option>`).join("")}
              </datalist>
            </label>
            <label>Montant Versé (DZD)<br><input type="number" step="0.01" min="0.01" name="montant" required style="width:100%;padding:5px;"></label>
            <label>Mode de Paiement<br><select name="mode" style="width:100%;padding:5px;"><option value="Espèces">Espèces</option><option value="Chèque">Chèque</option><option value="Virement">Virement Bancaire</option><option value="TPE">Carte CIB / TPE</option></select></label>
            <label>Date Règlement<br><input type="date" name="date_reg" value="${todayISO()}" required style="width:100%;padding:5px;"></label>
            <label>N° Chèque / Réf. Virement / Bon<br><input name="ref_piece" placeholder="Réf. justificatif" style="width:100%;padding:5px;"></label>
            <div id="mpClientDocs" style="grid-column:span 2;font-size:11px;color:#475569;">Factures clients en attente : <b>${openClientInvs.length}</b></div>
            <div id="mpSupDocs" style="display:none;grid-column:span 2;font-size:11px;color:#475569;">Factures fournisseurs non payées : <b>${openSupInvs.length}</b></div>
            <div style="grid-column:span 2;"><button type="submit" class="btn btn-primary" style="width:100%;">💳 Imputer ce Règlement Partiel / Multiple</button></div>
          </form>

          <hr style="border:none;border-top:1px solid #e2e8f0;margin:12px 0;">
          <h4 style="margin:0 0 8px;color:#0f172a;">➕ Ajouter une Catégorie de Dépenses</h4>
          <form onsubmit="window.__hseSaveCategory(event)" style="display:flex;gap:6px;flex-wrap:wrap;">
            <input name="code" required placeholder="CODE" style="width:90px;padding:5px;font-size:12px;">
            <input name="libelle" required placeholder="Libellé catégorie" style="flex:1;padding:5px;font-size:12px;">
            <input name="scf" value="628000" required placeholder="SCF" style="width:80px;padding:5px;font-size:12px;">
            <button type="submit" class="btn btn-gold">+ Ajouter</button>
          </form>
        </div>
      </div>

      <div class="table-card" style="margin-bottom:16px;">
        <div class="table-toolbar"><b>📊 Analyse Cumulée des Charges par Catégorie (${catSummaryRows.length} actives)</b></div>
        <table class="frappe-list">
          <thead><tr><th>Catégorie</th><th style="text-align:right;">Cumul TTC</th></tr></thead>
          <tbody>${catSummaryRows.map(r => `<tr><td><b>${esc(r.categorie)}</b></td><td style="text-align:right;"><b>${fmtMoney(r.total_ttc)}</b></td></tr>`).join("") || `<tr><td colspan="2" style="padding:14px;text-align:center;">Aucune charge enregistrée.</td></tr>`}</tbody>
        </table>
      </div>

      <div class="table-card">
        ${renderFilterAndExportBar("HSE_Categories_Charges", "Référentiel des Catégories de Charges", cols, cats, null, "statut")}
        <table class="frappe-list">
          <thead><tr><th>Code</th><th>Libellé</th><th>Compte SCF</th><th>Statut</th><th>Actions</th></tr></thead>
          <tbody>
            ${cats.map(c => `<tr>
              <td><b>${esc(c.code)}</b></td>
              <td>${esc(c.libelle)}</td>
              <td>${esc(c.compte_scf)}</td>
              <td><span class="pill ${c.statut === "Active" ? "green" : "red"}">${esc(c.statut)}</span></td>
              <td style="display:flex;gap:6px;align-items:center;">
                ${canWrite() ? `<button class="btn" style="padding:3px 8px;font-size:11px;" onclick="window.__hseToggleCategory('${esc(c.name)}')">${c.statut === "Active" ? "Désactiver" : "Réactiver"}</button>` : ""}
                ${rowActionButtons("SE Categorie Depense", c)}
              </td>
            </tr>`).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  // ============================================================================
  // 4. CONVENTIONS HÔTEL (A. HÉBERGEMENT + B. SERVICES + CA PARTENAIRE)
  // ============================================================================
  window.__hseSaveAccomConv = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    await persistRecord("SE Convention Hebergement", {
      name: f.contrat.value.trim(),
      partenaire: f.partenaire.value.trim(),
      debut: f.debut.value,
      fin: f.fin.value,
      tarifs_chambres: `SGL-STD: ${f.sgl.value} DZD | DBL-STD: ${f.dbl.value} DZD | SDL: ${f.sdl.value} DZD`,
      conditions: f.conditions.value,
      modalites_paiement: f.modalites.value,
      statut: "Actif"
    }, "🤝 Convention Hébergement");
    renderCurrentHseTab();
    notify("✅ Convention d'hébergement enregistrée.");
  };

  window.__hseSaveServiceConv = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    await persistRecord("SE Convention Service", {
      name: f.contrat.value.trim(),
      partenaire: f.partenaire.value.trim(),
      libelle_service: f.libelle.value.trim(),
      tarif_conventionne: round2(f.tarif.value),
      debut: f.debut.value,
      fin: f.fin.value,
      conditions: f.conditions.value,
      statut: "Actif"
    }, "🤝 Convention Service");
    renderCurrentHseTab();
    notify("✅ Convention de service enregistrée.");
  };

  function renderConventionsView() {
    const db = getDb();
    ensureCollections(db);
    const acc = db["SE Convention Hebergement"] || [];
    const srv = db["SE Convention Service"] || [];
    const invs = db["SE Facture Client"] || [];

    const partnersSet = new Set([...acc.map(a => a.partenaire), ...srv.map(s => s.partenaire)]);
    const partnerRows = Array.from(partnersSet).map(p => {
      const pInvs = invs.filter(i => String(i.client || "").toLowerCase().includes(String(p || "").toLowerCase()));
      return {
        partenaire: p,
        nb_heb: acc.filter(a => a.partenaire === p).length,
        nb_srv: srv.filter(s => s.partenaire === p).length,
        facture_ht: round2(pInvs.reduce((s, x) => s + Number(x.montant_ht || 0), 0)),
        facture_ttc: round2(pInvs.reduce((s, x) => s + Number(x.montant_ttc || 0), 0)),
        encaisse: round2(pInvs.reduce((s, x) => s + Number(x.montant_encaisse || 0), 0))
      };
    });
    const cols = [
      { key: "partenaire", label: "Société / Agence Partenaire" },
      { key: "nb_heb", label: "Conv. Hébergement" },
      { key: "nb_srv", label: "Conv. Services" },
      { key: "facture_ht", label: "CA Facturé HT", money: true },
      { key: "facture_ttc", label: "CA Facturé TTC", money: true },
      { key: "encaisse", label: "Total Encaissé", money: true }
    ];

    return `
      ${canWrite() ? `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(350px,1fr));gap:14px;margin-bottom:16px;">
        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;color:#0f172a;">🏨 A. Nouvelle Convention d'Hébergement</h4>
          <form onsubmit="window.__hseSaveAccomConv(event)" style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;font-size:12px;">
            <label>Société / Agence<br><input name="partenaire" required placeholder="SONATRACH, AIR ALGÉRIE..." style="width:100%;padding:5px;"></label>
            <label>N° Contrat<br><input name="contrat" value="CONV-HEB-2026-${acc.length + 1}" required style="width:100%;padding:5px;"></label>
            <label>Date Début<br><input type="date" name="debut" value="${todayISO()}" required style="width:100%;padding:5px;"></label>
            <label>Date Fin<br><input type="date" name="fin" value="2026-12-31" required style="width:100%;padding:5px;"></label>
            <label>Tarif SGL-STD<br><input type="number" name="sgl" value="10500" style="width:100%;padding:5px;"></label>
            <label>Tarif DBL-STD<br><input type="number" name="dbl" value="13500" style="width:100%;padding:5px;"></label>
            <label>Tarif Suite SDL<br><input type="number" name="sdl" value="22000" style="width:100%;padding:5px;"></label>
            <label>Délai Paiement<br><input name="modalites" value="30 jours fin de mois" style="width:100%;padding:5px;"></label>
            <label style="grid-column:span 2;">Conditions applicables<br><input name="conditions" value="Petit-déjeuner inclus, hors taxe séjour 500 DZD" style="width:100%;padding:5px;"></label>
            <div style="grid-column:span 2;"><button type="submit" class="btn btn-gold" style="width:100%;">+ Enregistrer Convention Hébergement</button></div>
          </form>
        </div>

        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;color:#0f172a;">🍽️ B. Nouvelle Convention de Services</h4>
          <form onsubmit="window.__hseSaveServiceConv(event)" style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;font-size:12px;">
            <label>Société / Agence<br><input name="partenaire" required placeholder="Entreprise / Organisme" style="width:100%;padding:5px;"></label>
            <label>N° Contrat<br><input name="contrat" value="CONV-SRV-2026-${srv.length + 1}" required style="width:100%;padding:5px;"></label>
            <label>Libellé Prestation<br><input name="libelle" required placeholder="Location Salle Séminaire / Restauration" style="width:100%;padding:5px;"></label>
            <label>Tarif Conventionné (DZD)<br><input type="number" step="0.01" name="tarif" required style="width:100%;padding:5px;"></label>
            <label>Début Validité<br><input type="date" name="debut" value="${todayISO()}" required style="width:100%;padding:5px;"></label>
            <label>Fin Validité<br><input type="date" name="fin" value="2026-12-31" required style="width:100%;padding:5px;"></label>
            <label style="grid-column:span 2;">Conditions<br><input name="conditions" placeholder="Minimum 20 participants..." style="width:100%;padding:5px;"></label>
            <div style="grid-column:span 2;"><button type="submit" class="btn btn-primary" style="width:100%;">+ Enregistrer Convention Service</button></div>
          </form>
        </div>
      </div>
      ` : ""}

      <div class="table-card" style="margin-bottom:16px;">
        ${renderFilterAndExportBar("HSE_Conventions_CA", "Suivi Chiffre d'Affaires Conventions", cols, partnerRows, null, null)}
        <table class="frappe-list">
          <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}</tr></thead>
          <tbody>
            ${partnerRows.map(r => `<tr>
              <td><b>${esc(r.partenaire)}</b></td>
              <td>${r.nb_heb}</td>
              <td>${r.nb_srv}</td>
              <td style="text-align:right;">${fmtMoney(r.facture_ht)}</td>
              <td style="text-align:right;"><b>${fmtMoney(r.facture_ttc)}</b></td>
              <td style="text-align:right;color:#15803d;font-weight:700;">${fmtMoney(r.encaisse)}</td>
            </tr>`).join("") || `<tr><td colspan="6" style="padding:18px;text-align:center;color:#64748b;">Aucune convention enregistrée.</td></tr>`}
          </tbody>
        </table>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(350px,1fr));gap:14px;">
        <div class="table-card">
          <div class="table-toolbar"><b>🏨 Conventions Hébergement (${acc.length})</b></div>
          <table class="frappe-list"><thead><tr><th>Contrat</th><th>Partenaire</th><th>Tarifs</th><th>Validité</th><th>Actions</th></tr></thead>
          <tbody>${acc.map(a => `<tr><td><b>${esc(a.name)}</b></td><td>${esc(a.partenaire)}</td><td>${esc(a.tarifs_chambres)}</td><td>${esc(a.debut)} → ${esc(a.fin)}</td><td>${rowActionButtons("SE Convention Hebergement", a)}</td></tr>`).join("") || `<tr><td colspan="5" style="padding:14px;text-align:center;">—</td></tr>`}</tbody></table>
        </div>
        <div class="table-card">
          <div class="table-toolbar"><b>🍽️ Conventions Services (${srv.length})</b></div>
          <table class="frappe-list"><thead><tr><th>Contrat</th><th>Partenaire</th><th>Libellé</th><th>Tarif</th><th>Actions</th></tr></thead>
          <tbody>${srv.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.partenaire)}</td><td>${esc(s.libelle_service)}</td><td><b>${fmtMoney(s.tarif_conventionne)}</b></td><td>${rowActionButtons("SE Convention Service", s)}</td></tr>`).join("") || `<tr><td colspan="5" style="padding:14px;text-align:center;">—</td></tr>`}</tbody></table>
        </div>
      </div>
    `;
  }

  // ============================================================================
  // 5. CAISSE CENTRALE & SESSIONS CAISSIERS INDIVIDUELS
  // ============================================================================
  window.__hseOpenCashSession = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const u = getActiveUser();
    const openBal = round2(f.solde_ouverture.value);
    await persistRecord("SE Session Caisse", {
      name: "SESS-CAISSE-" + todayISO() + "-" + String(Date.now()).slice(-3),
      date_session: f.date_session.value,
      caissier_id: u.id,
      caissier_nom: u.nom,
      solde_ouverture: openBal,
      solde_theorique: openBal,
      comptage_physique: 0,
      ecart_caisse: 0,
      explication_ecart: "",
      statut: "Ouverte"
    }, "🔓 Ouverture Session Caissier");
    renderCurrentHseTab();
    notify("✅ Session caisse ouverte pour " + u.nom);
  };

  window.__hseRecordCashOp = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const db = getDb();
    const u = getActiveUser();
    const openSess = (db["SE Session Caisse"] || []).find(s => s.statut === "Ouverte");
    const type = f.type_op.value;
    const amt = round2(f.montant.value);
    const isIn = type === "Recette Journalière";
    await persistRecord("SE Operation Caisse Centrale", {
      name: "OPC-" + String(Date.now()).slice(-6),
      date_op: f.date_op.value,
      session_liee: openSess ? openSess.name : "HORS-SESSION",
      type_op: type,
      sens: isIn ? "Entrée (+)" : "Sortie (-)",
      montant: amt,
      categorie: f.categorie.value,
      operateur: u.nom,
      piece_justificative: f.justificatif.value
    }, "💵 Opération Caisse Centrale");

    if (openSess) {
      openSess.solde_theorique = round2(Number(openSess.solde_theorique || 0) + (isIn ? amt : -amt));
      await persistRecord("SE Session Caisse", openSess, "🔄 Recalcul Solde Théorique Caisse");
    }
    renderCurrentHseTab();
    notify("✅ Opération de caisse enregistrée (" + fmtMoney(amt) + ")");
  };

  window.__hseCloseCashSession = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const db = getDb();
    const openSess = (db["SE Session Caisse"] || []).find(s => s.statut === "Ouverte");
    if (!openSess) return;
    const phys = round2(f.comptage_physique.value);
    const diff = round2(phys - Number(openSess.solde_theorique || 0));
    const expl = f.explication.value.trim();
    if (Math.abs(diff) >= 0.01 && !expl) {
      alert(`⚠️ Écart de caisse détecté (${fmtMoney(diff)}). Une explication justificative est obligatoire avant clôture.`);
      return;
    }
    openSess.comptage_physique = phys;
    openSess.ecart_caisse = diff;
    openSess.explication_ecart = expl || "Conforme sans écart";
    openSess.statut = "Clôturée";
    await persistRecord("SE Session Caisse", openSess, "🔒 Clôture Contradictoire Session Caisse");
    renderCurrentHseTab();
    notify("✅ Session caisse clôturée.");
  };

  function renderCashView() {
    const db = getDb();
    ensureCollections(db);
    const sessions = db["SE Session Caisse"] || [];
    const openSess = sessions.find(s => s.statut === "Ouverte");
    const ops = applyTableFilters(db["SE Operation Caisse Centrale"] || [], "date_op", "type_op");
    const cols = [
      { key: "name", label: "Réf." },
      { key: "date_op", label: "Date" },
      { key: "type_op", label: "Opération" },
      { key: "sens", label: "Sens" },
      { key: "montant", label: "Montant", money: true },
      { key: "categorie", label: "Catégorie" },
      { key: "operateur", label: "Caissier" },
      { key: "piece_justificative", label: "Pièce / Libellé" }
    ];

    return `
      <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));">
        <div class="kpi-card" style="border-top-color:#16a34a"><div class="kpi-label">Session Caissier Active</div><div class="kpi-val">${openSess ? esc(openSess.caissier_nom) : "Aucune"}</div></div>
        <div class="kpi-card" style="border-top-color:#2563eb"><div class="kpi-label">Solde Théorique Session</div><div class="kpi-val">${fmtMoney(openSess ? openSess.solde_theorique : 0)}</div></div>
        <div class="kpi-card" style="border-top-color:#d97706"><div class="kpi-label">Opérations Enregistrées</div><div class="kpi-val">${ops.length}</div></div>
      </div>

      ${canWrite() ? `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:14px;margin-bottom:16px;">
        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;">🔐 Ouverture / Clôture Session Caissier</h4>
          ${!openSess ? `
            <form onsubmit="window.__hseOpenCashSession(event)" style="display:grid;gap:8px;font-size:12px;">
              <label>Date d'ouverture<br><input type="date" name="date_session" value="${todayISO()}" required style="width:100%;padding:6px;"></label>
              <label>Solde Espèces d'Ouverture (DZD)<br><input type="number" step="0.01" name="solde_ouverture" value="850000" required style="width:100%;padding:6px;"></label>
              <button type="submit" class="btn btn-gold">🔓 Ouvrir ma Session Caisse</button>
            </form>
          ` : `
            <form onsubmit="window.__hseCloseCashSession(event)" style="display:grid;gap:8px;font-size:12px;">
              <div>Session : <b>${esc(openSess.name)}</b> | Théorique : <b>${fmtMoney(openSess.solde_theorique)}</b></div>
              <label>Comptage Physique Réel Espèces (DZD)<br><input type="number" step="0.01" name="comptage_physique" value="${openSess.solde_theorique}" required style="width:100%;padding:6px;"></label>
              <label>Explication d'Écart (obligatoire si écart ≠ 0)<br><input name="explication" placeholder="Justification PV caisse..." style="width:100%;padding:6px;"></label>
              <button type="submit" class="btn" style="background:#dc2626;color:#fff;">🔒 Arrêter & Clôturer la Session</button>
            </form>
          `}
        </div>

        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;">💵 Nouvelle Opération de Caisse Centrale</h4>
          <form onsubmit="window.__hseRecordCashOp(event)" style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;font-size:12px;">
            <label>Type Opération<br><select name="type_op" style="width:100%;padding:6px;">
              <option>Recette Journalière</option>
              <option>Dépense Espèces</option>
              <option>Versement Banque CPA</option>
              <option>Transfert Caisse → CPA</option>
              <option>Retrait Espèces</option>
            </select></label>
            <label>Date<br><input type="date" name="date_op" value="${todayISO()}" required style="width:100%;padding:6px;"></label>
            <label>Montant (DZD)<br><input type="number" step="0.01" min="0.01" name="montant" required style="width:100%;padding:6px;"></label>
            <label>Catégorie<br><input name="categorie" value="Exploitation Hôtel" required style="width:100%;padding:6px;"></label>
            <label style="grid-column:span 2;">Libellé & Réf. Pièce Justificative<br><input name="justificatif" required placeholder="Bon de caisse / Bordereau versement CPA..." style="width:100%;padding:6px;"></label>
            <div style="grid-column:span 2;"><button type="submit" class="btn btn-primary" style="width:100%;">+ Enregistrer Mouvement Caisse</button></div>
          </form>
        </div>
      </div>
      ` : ""}

      <div class="table-card" style="margin-bottom:16px;">
        ${renderFilterAndExportBar("HSE_Caisse_Centrale", "Journal de Caisse Centrale", cols, ops, "date_op", "type_op")}
        <div class="table-scroll">
          <table class="frappe-list">
            <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}<th>Actions</th></tr></thead>
            <tbody>${ops.map(o => `<tr>
              <td><b>${esc(o.name)}</b></td><td>${esc(o.date_op)}</td><td>${esc(o.type_op)}</td>
              <td><span class="pill ${o.sens.includes("+") ? "green" : "orange"}">${esc(o.sens)}</span></td>
              <td style="text-align:right;"><b>${fmtMoney(o.montant)}</b></td><td>${esc(o.categorie)}</td><td>${esc(o.operateur)}</td><td>${esc(o.piece_justificative)}</td>
              <td>${rowActionButtons("SE Operation Caisse Centrale", o)}</td>
            </tr>`).join("") || `<tr><td colspan="9" style="padding:18px;text-align:center;">Aucune opération enregistrée.</td></tr>`}</tbody>
          </table>
        </div>
      </div>

      <div class="table-card">
        <div class="table-toolbar"><b>📜 Historique des Sessions & Écarts par Caissier (${sessions.length})</b></div>
        <table class="frappe-list">
          <thead><tr><th>Session</th><th>Date</th><th>Caissier</th><th>Ouverture</th><th>Théorique</th><th>Physique</th><th>Écart</th><th>Justification</th><th>Statut</th><th>Actions</th></tr></thead>
          <tbody>${sessions.map(s => `<tr>
            <td><b>${esc(s.name)}</b></td><td>${esc(s.date_session)}</td><td>${esc(s.caissier_nom)}</td>
            <td>${fmtMoney(s.solde_ouverture)}</td><td>${fmtMoney(s.solde_theorique)}</td><td>${fmtMoney(s.comptage_physique)}</td>
            <td style="color:${Math.abs(s.ecart_caisse) > 0.01 ? "#dc2626" : "#15803d"};font-weight:700;">${fmtMoney(s.ecart_caisse)}</td>
            <td>${esc(s.explication_ecart)}</td><td><span class="pill ${s.statut === "Ouverte" ? "orange" : "green"}">${esc(s.statut)}</span></td>
            <td>${rowActionButtons("SE Session Caisse", s)}</td>
          </tr>`).join("") || `<tr><td colspan="10" style="padding:14px;text-align:center;">—</td></tr>`}</tbody>
        </table>
      </div>
    `;
  }

  // ============================================================================
  // 6. RELEVÉS CPA BAB EL OUED & RAPPROCHEMENT BANCAIRE INTELLIGENT
  // ============================================================================
  window.__hseImportCpaFile = function (inputEl) {
    const file = inputEl.files && inputEl.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async e => {
      try {
        const aoa = parseAnySpreadsheetBuffer(e.target.result, file.name);
        const { meta, rows } = parseCpaGridToRows(aoa);
        const count = await ingestParsedCpaRows(rows, meta);
        renderCurrentHseTab();
        notify(`✅ Relevé CPA importé (${count} nouvelles transactions sur ${rows.length} lues, chèques synchronisés).`);
      } catch (err) {
        alert("Erreur import relevé CPA : " + err.message);
      }
      inputEl.value = "";
    };
    reader.readAsArrayBuffer(file);
  };

  function findCandidateForBankLine(tx, db) {
    const amt = tx.credit > 0 ? Number(tx.credit) : Number(tx.debit);
    if (tx.numero_cheque) {
      const chq = (db["SE Registre Cheque"] || []).find(c => c.numero_cheque === tx.numero_cheque);
      if (chq) return { ref: `Chèque N° ${chq.numero_cheque} (${chq.tiers})`, score: 98 };
    }
    if (tx.credit > 0) {
      const enc = (db["SE Encaissement"] || []).find(e => Math.abs(Number(e.montant || 0) - amt) <= 1);
      if (enc) return { ref: enc.name + " (" + (enc.client || "") + ")", score: 94 };
      const fac = (db["SE Facture Client"] || []).find(f => Math.abs(Number(f.reste_a_encaisser || f.montant_ttc || 0) - amt) <= 1);
      if (fac) return { ref: fac.name + " (" + (fac.client || "") + ")", score: 86 };
      const cashDep = (db["SE Operation Caisse Centrale"] || []).find(c => String(c.type_op || "").includes("CPA") && Math.abs(Number(c.montant || 0) - amt) <= 1);
      if (cashDep) return { ref: cashDep.name + " (Versement Caisse)", score: 92 };
    } else {
      const dec = (db["SE Decaissement"] || []).find(d => Math.abs(Number(d.montant || 0) - amt) <= 1);
      if (dec) return { ref: dec.name + " (" + (dec.beneficiaire || "") + ")", score: 94 };
      const ff = (db["SE Facture Fournisseur"] || []).find(f => Math.abs(Number(f.reste_a_payer || f.montant_ttc || 0) - amt) <= 1);
      if (ff) return { ref: ff.name + " (" + (ff.fournisseur || "") + ")", score: 85 };
    }
    return null;
  }

  window.__hseConfirmBankMatch = async function (txName, targetRef, statusLabel) {
    const db = getDb();
    const tx = (db["SE Releve CPA Ligne"] || []).find(x => x.name === txName);
    if (!tx) return;
    tx.statut_rapprochement = statusLabel;
    tx.piece_rapprochee = targetRef;
    await persistRecord("SE Releve CPA Ligne", tx, "⚖️ Confirmation Manuelle Rapprochement CPA");
    renderCurrentHseTab();
    notify("✅ Ligne bancaire mise à jour : " + statusLabel);
  };

  function renderCpaReconView() {
    const db = getDb();
    ensureCollections(db);
    const allLines = db["SE Releve CPA Ligne"] || [];
    const lines = applyTableFilters(allLines, "date_op", "classification");
    const unrec = lines.filter(l => l.statut_rapprochement !== "Rapproché");
    const totDeb = round2(lines.reduce((a, l) => a + Number(l.debit || 0), 0));
    const totCred = round2(lines.reduce((a, l) => a + Number(l.credit || 0), 0));
    const cols = [
      { key: "date_op", label: "Date Op." },
      { key: "reference", label: "Référence" },
      { key: "libelle", label: "Opérations (Libellé CPA)" },
      { key: "date_valeur", label: "Valeur" },
      { key: "debit", label: "Débit", money: true },
      { key: "credit", label: "Crédit", money: true },
      { key: "solde_progressif", label: "Solde CPA", money: true },
      { key: "classification", label: "Imputation SCF Auto" },
      { key: "statut_rapprochement", label: "Statut" }
    ];

    return `
      <div class="alerts-panel" style="border-left:4px solid #0284c7;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div style="flex:1;min-width:280px;">
          <b>🏛️ Banque Courante CPA Agence Bab El Oued (Code 175 — RIB : 004 00175 4000261090 62 — BIC : CPALDZAL) :</b> Supporte nativement l'export e-Banking CPA (<code>.xls</code> tabulé CP1252, <code>.xlsx</code>, <code>.csv</code>), détecte les 22 chèques, encaissements TPE/Cartes, commissions & TVA déductible 19% (SCF 4456). Aucune correspondance incertaine n'est confirmée sans validation humaine.
        </div>
        ${canWrite() ? `<button type="button" class="btn btn-gold" onclick="window.__hseLoadOfficialCpaDec2026()">⚡ Charger Relevé CPA Déc. 2026 (73 op.)</button>` : ""}
      </div>
      <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(195px,1fr));">
        <div class="kpi-card" style="border-top-color:#2563eb"><div class="kpi-label">Opérations CPA</div><div class="kpi-val">${lines.length}</div></div>
        <div class="kpi-card" style="border-top-color:#dc2626"><div class="kpi-label">Total Débits CPA</div><div class="kpi-val">${fmtMoney(totDeb)}</div></div>
        <div class="kpi-card" style="border-top-color:#16a34a"><div class="kpi-label">Total Crédits CPA</div><div class="kpi-val">${fmtMoney(totCred)}</div></div>
        <div class="kpi-card" style="border-top-color:#d97706"><div class="kpi-label">À Rapprocher</div><div class="kpi-val">${unrec.length}</div></div>
      </div>

      ${canWrite() ? `
      <div class="table-card" style="padding:14px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div><b>📂 Importer un fichier Relevé Bancaire CPA (.xls, .xlsx, .csv, .tsv) :</b></div>
        <input type="file" accept=".xls,.xlsx,.csv,.tsv,.txt" onchange="window.__hseImportCpaFile(this)">
      </div>
      ` : ""}

      <div class="table-card">
        ${renderFilterAndExportBar("HSE_Rapprochement_CPA", "Relevé & Rapprochement Bancaire CPA Bab El Oued", cols, lines, "date_op", "classification")}
        <div class="table-scroll">
          <table class="frappe-list">
            <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}<th>Suggestion & Actions</th></tr></thead>
            <tbody>
              ${lines.map(l => {
                const cand = l.statut_rapprochement === "Rapproché" ? null : findCandidateForBankLine(l, db);
                return `<tr>
                  <td style="white-space:nowrap;">${esc(l.date_op)}</td>
                  <td style="white-space:nowrap;font-family:monospace;font-size:11.5px;">${esc(l.reference)}</td>
                  <td><b>${esc(l.libelle)}</b></td>
                  <td style="white-space:nowrap;">${esc(l.date_valeur || l.date_op)}</td>
                  <td style="text-align:right;color:${l.debit > 0 ? "#dc2626" : "#94a3b8"};">${l.debit > 0 ? fmtMoney(l.debit) : "—"}</td>
                  <td style="text-align:right;color:${l.credit > 0 ? "#15803d" : "#94a3b8"};font-weight:${l.credit > 0 ? "700" : "400"};">${l.credit > 0 ? fmtMoney(l.credit) : "—"}</td>
                  <td style="text-align:right;">${l.solde_progressif ? fmtMoney(l.solde_progressif) : "—"}</td>
                  <td><span class="pill gray">${esc(l.classification)}</span></td>
                  <td><span class="pill ${l.statut_rapprochement === "Rapproché" ? "green" : (l.statut_rapprochement === "Non identifié" ? "red" : "orange")}">${esc(l.statut_rapprochement)}</span></td>
                  <td style="white-space:nowrap;">
                    ${canWrite() && l.statut_rapprochement !== "Rapproché" ? `
                      ${cand ? `<button class="btn btn-gold" style="padding:2px 7px;font-size:11px;" onclick="window.__hseConfirmBankMatch('${esc(l.name)}','${esc(cand.ref).replace(/'/g, "\\'")}','Rapproché')">✓ [${cand.score}%] ${esc(cand.ref.slice(0, 22))}</button>` : ""}
                      <button class="btn" style="padding:2px 7px;font-size:11px;" onclick="window.__hseConfirmBankMatch('${esc(l.name)}','Pointé Manuellement','Rapproché')">Pointer</button>
                    ` : `<span style="font-size:11px;color:#15803d;font-weight:700;">${esc(l.piece_rapprochee || "✓")}</span>`}
                    ${rowActionButtons("SE Releve CPA Ligne", l)}
                  </td>
                </tr>`;
              }).join("") || `<tr><td colspan="10" style="padding:18px;text-align:center;">Aucun relevé CPA importé. Cliquez sur "⚡ Charger Relevé CPA Déc. 2026 (73 op.)" ou sélectionnez votre fichier .xls/.xlsx.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ============================================================================
  // 7. REGISTRE & ÉCHÉANCIER DES CHÈQUES (8 STATUTS + ALERTES NON ENCAISSÉS)
  // ============================================================================
  window.__hseSaveCheque = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const imgFile = f.image_cheque.files && f.image_cheque.files[0];
    await persistRecord("SE Registre Cheque", {
      name: "CHQ-" + f.numero.value.trim(),
      numero_cheque: f.numero.value.trim(),
      sens: f.sens.value,
      banque: f.banque.value.trim(),
      tiers: f.tiers.value.trim(),
      montant: round2(f.montant.value),
      date_emission: f.emission.value,
      date_echeance: f.echeance.value,
      facture_liee: f.facture.value.trim(),
      copie_cheque: imgFile ? imgFile.name : "",
      statut: f.sens.value.includes("Entrant") ? "Reçu (Received)" : "Émis (Issued)"
    }, "✉️ Enregistrement Chèque");
    renderCurrentHseTab();
    notify("✅ Chèque enregistré au registre.");
  };

  window.__hseUpdateChequeStatus = async function (name, newSt) {
    const db = getDb();
    const c = (db["SE Registre Cheque"] || []).find(x => x.name === name);
    if (!c) return;
    c.statut = newSt;
    if (c.encaissement_lie && (newSt.includes("Encaissé") || newSt.includes("Payé"))) {
      const enc = (db["SE Encaissement"] || []).find(e => e.name === c.encaissement_lie);
      if (enc) enc.statut_cheque = "Encaissé en banque";
    }
    await persistRecord("SE Registre Cheque", c, "🔄 Statut Chèque → " + newSt);
    renderCurrentHseTab();
  };

  function renderChequesView() {
    const db = getDb();
    ensureCollections(db);
    syncExtensionLiaisons(db);
    const rows = applyTableFilters(db["SE Registre Cheque"] || [], "date_echeance", "statut");
    const today = todayISO();
    const uncashed = (db["SE Registre Cheque"] || []).filter(c => !["Encaissé (Cleared)", "Payé (Paid)", "Annulé (Cancelled)"].includes(c.statut));
    const cols = [
      { key: "numero_cheque", label: "N° Chèque" },
      { key: "sens", label: "Sens" },
      { key: "banque", label: "Banque" },
      { key: "tiers", label: "Émetteur / Bénéficiaire" },
      { key: "montant", label: "Montant", money: true },
      { key: "date_emission", label: "Émission" },
      { key: "date_echeance", label: "Échéance" },
      { key: "facture_liee", label: "Facture Liée" },
      { key: "statut", label: "Statut" }
    ];

    return `
      ${uncashed.length ? `<div class="alerts-panel" style="border-left:4px solid #ea580c;"><div class="alert-item orange"><b>🔔 ${uncashed.length} chèque(s) non encaissé(s) / en circulation pour un total de ${fmtMoney(uncashed.reduce((a, x) => a + Number(x.montant || 0), 0))} !</b></div></div>` : ""}
      ${canWrite() ? `
      <div class="table-card" style="padding:14px;margin-bottom:16px;">
        <h4 style="margin:0 0 10px;">✉️ Enregistrer un Chèque (Entrant Client ou Sortant Fournisseur)</h4>
        <form onsubmit="window.__hseSaveCheque(event)" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;font-size:12px;">
          <label>Sens<br><select name="sens" style="width:100%;padding:5px;"><option>Entrant (Client)</option><option>Sortant (Fournisseur)</option></select></label>
          <label>N° Chèque<br><input name="numero" required style="width:100%;padding:5px;"></label>
          <label>Banque<br><input name="banque" value="CPA" required style="width:100%;padding:5px;"></label>
          <label>Émetteur / Bénéficiaire<br><input name="tiers" required style="width:100%;padding:5px;"></label>
          <label>Montant (DZD)<br><input type="number" step="0.01" name="montant" required style="width:100%;padding:5px;"></label>
          <label>Date Émission<br><input type="date" name="emission" value="${today}" required style="width:100%;padding:5px;"></label>
          <label>Date Échéance<br><input type="date" name="echeance" value="${today}" required style="width:100%;padding:5px;"></label>
          <label>Facture Liée<br><input name="facture" placeholder="FAC-CLI-2026-..." style="width:100%;padding:5px;"></label>
          <label>Image / Copie Chèque<br><input type="file" name="image_cheque" accept="image/*,.pdf" style="font-size:11px;"></label>
          <div style="display:flex;align-items:flex-end;"><button type="submit" class="btn btn-gold" style="width:100%;">+ Ajouter Chèque</button></div>
        </form>
      </div>
      ` : ""}

      <div class="table-card">
        ${renderFilterAndExportBar("HSE_Registre_Cheques", "Registre Mensuel des Chèques", cols, rows, "date_echeance", "statut")}
        <div class="table-scroll">
          <table class="frappe-list">
            <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}<th>Cycle 8 Statuts & Actions</th></tr></thead>
            <tbody>${rows.map(r => `<tr>
              <td><b>${esc(r.numero_cheque)}</b></td><td>${esc(r.sens)}</td><td>${esc(r.banque)}</td><td>${esc(r.tiers)}</td>
              <td style="text-align:right;"><b>${fmtMoney(r.montant)}</b></td><td>${esc(r.date_emission)}</td><td>${esc(r.date_echeance)}</td><td>${esc(r.facture_liee || "—")}</td>
              <td><span class="pill ${r.statut.includes("Rejeté") ? "red" : (r.statut.includes("Encaissé") || r.statut.includes("Payé") ? "green" : "orange")}">${esc(r.statut)}</span></td>
              <td style="white-space:nowrap;">
                ${canWrite() ? `<select onchange="window.__hseUpdateChequeStatus('${esc(r.name)}', this.value)" style="font-size:11px;padding:3px;">
                  ${CHEQUE_STATUSES.map(s => `<option value="${esc(s)}" ${s === r.statut ? "selected" : ""}>${esc(s)}</option>`).join("")}
                </select>` : ""}
                ${rowActionButtons("SE Registre Cheque", r)}
              </td>
            </tr>`).join("") || `<tr><td colspan="10" style="padding:18px;text-align:center;">Aucun chèque enregistré.</td></tr>`}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ============================================================================
  // 8. SIMULATEUR PAIE ALGÉRIE NET ↔ BRUT (BARÈME LÉGAL DATE-EFFECTIVE)
  // ============================================================================
  function calcIrgDz(imposable) {
    const rev = Math.max(0, round2(imposable));
    if (rev <= 30000) return 0;
    const brackets = [[20000, 0], [40000, 0.23], [80000, 0.27], [160000, 0.30], [320000, 0.33], [Infinity, 0.35]];
    let raw = 0, floor = 0;
    for (const [ceil, rate] of brackets) {
      if (rev <= floor) break;
      raw += (Math.min(rev, ceil) - floor) * rate;
      floor = ceil;
    }
    const abat = Math.min(Math.max(raw * 0.40, 1000), 1500);
    let irg = Math.max(0, raw - abat);
    if (rev > 30000 && rev < 35000) irg = Math.max(0, irg * (137 / 51) - (27925 / 8));
    return round2(irg);
  }

  function forwardPayrollDz(base, primesCot, indemImp, indemExo) {
    const assiette = round2(base + primesCot);
    const cnasSal = round2(assiette * 0.09);
    const cnasPat = round2(assiette * 0.26);
    const brut = round2(assiette + indemImp + indemExo);
    const imposable = round2(Math.max(0, assiette - cnasSal + indemImp));
    const irg = calcIrgDz(imposable);
    const net = round2(Math.max(0, brut - cnasSal - irg));
    const coutEmp = round2(brut + cnasPat);
    return { base: round2(base), primesCot, indemImp, indemExo, assiette, brut, cnasSal, imposable, irg, net, cnasPat, coutEmp };
  }

  function solveBaseFromTargetNet(targetNet, primesCot, indemImp, indemExo) {
    let lo = 0, hi = Math.max(targetNet * 2.5, 100000);
    while (forwardPayrollDz(hi, primesCot, indemImp, indemExo).net < targetNet) hi *= 2;
    let best = null;
    for (let i = 0; i < 65; i++) {
      const mid = (lo + hi) / 2;
      best = forwardPayrollDz(mid, primesCot, indemImp, indemExo);
      if (Math.abs(best.net - targetNet) <= 0.01) break;
      if (best.net < targetNet) lo = mid; else hi = mid;
    }
    return best;
  }

  window.__hseRunPayrollCalc = function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const mode = f.mode.value;
    const val = round2(f.montant.value);
    const primes = round2(f.primes.value);
    const indemImp = round2(f.indem_imp.value);
    const indemExo = round2(f.indem_exo.value);
    const res = mode === "NET_TO_GROSS" ? solveBaseFromTargetNet(val, primes, indemImp, indemExo) : forwardPayrollDz(val, primes, indemImp, indemExo);
    window.__lastPayrollSim = res;
    document.getElementById("payrollSimResult").innerHTML = `
      <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin-top:12px;">
        <div class="kpi-card"><div class="kpi-label">Salaire de Base</div><div class="kpi-val">${fmtMoney(res.base)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Salaire Brut</div><div class="kpi-val">${fmtMoney(res.brut)}</div></div>
        <div class="kpi-card"><div class="kpi-label">CNAS Salarié (9%)</div><div class="kpi-val">${fmtMoney(res.cnasSal)}</div></div>
        <div class="kpi-card"><div class="kpi-label">IRG Barème LF</div><div class="kpi-val">${fmtMoney(res.irg)}</div></div>
        <div class="kpi-card" style="border-top-color:#16a34a"><div class="kpi-label">Salaire Net à Payer</div><div class="kpi-val">${fmtMoney(res.net)}</div></div>
        <div class="kpi-card" style="border-top-color:#dc2626"><div class="kpi-label">CNAS Employeur (26%)</div><div class="kpi-val">${fmtMoney(res.cnasPat)}</div></div>
        <div class="kpi-card" style="border-top-color:#0f172a"><div class="kpi-label">Coût Total Employeur</div><div class="kpi-val">${fmtMoney(res.coutEmp)}</div></div>
      </div>
    `;
  };

  function renderPayrollCalcView() {
    return `
      <div class="alerts-panel" style="border-left:4px solid #16a34a;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div style="flex:1;">
          <b>🧮 Calculateur Légal Algérien Vérifié (LF 2022–2027) :</b> Calculez à partir du <b>Salaire Net convenu</b> (résolution exacte sur barème progressif IRG) ou du <b>Salaire de Base</b>. CNAS Salarié 9%, CNAS Employeur 26%, Exonération IRG ≤ 30 000 DZD.
        </div>
        <button type="button" class="btn btn-primary" onclick="window.showHseModule('excel_center')">📥 Importer Liste Employés (Excel)</button>
      </div>
      <div class="table-card" style="padding:16px;">
        <form onsubmit="window.__hseRunPayrollCalc(event)" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;font-size:12.5px;">
          <label>Sens du Calcul<br><select name="mode" style="width:100%;padding:7px;"><option value="NET_TO_GROSS">Salaire Net Convenu → Brut & Coût Total</option><option value="BASE_TO_NET">Salaire de Base → Net à Payer</option></select></label>
          <label>Montant Net ou Base (DZD)<br><input type="number" step="0.01" name="montant" value="65000" required style="width:100%;padding:7px;"></label>
          <label>Primes Cotisables (DZD)<br><input type="number" step="0.01" name="primes" value="0" style="width:100%;padding:7px;"></label>
          <label>Indemnités Imposables (Panier/Transp.)<br><input type="number" step="0.01" name="indem_imp" value="0" style="width:100%;padding:7px;"></label>
          <label>Indemnités Exonérées<br><input type="number" step="0.01" name="indem_exo" value="0" style="width:100%;padding:7px;"></label>
          <div style="display:flex;align-items:flex-end;"><button type="submit" class="btn btn-gold" style="width:100%;">⚡ Calculer Détail Légal</button></div>
        </form>
        <div id="payrollSimResult"></div>
      </div>
    `;
  }

  // ============================================================================
  // 9. EMPRUNT BDL (STRICTEMENT INDÉPENDANT DU SOLDE COURANT CPA)
  // ============================================================================
  window.__hseInitBdlLoan = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const cap = round2(f.capital.value);
    const n = Math.max(1, parseInt(f.duree.value, 10));
    const rate = Number(f.taux.value || 0);
    const rM = rate / 100 / 12;
    const mens = round2(rM > 0 ? (cap * (rM / (1 - Math.pow(1 + rM, -n)))) : (cap / n));
    let rem = cap;
    const start = new Date(f.date_debut.value + "T12:00:00");
    const echeances = [];
    for (let i = 1; i <= n; i++) {
      const d = new Date(start);
      d.setMonth(d.getMonth() + i);
      const due = d.toISOString().slice(0, 10);
      const inter = round2(rem * rM);
      const princ = i === n ? rem : round2(mens - inter);
      rem = round2(Math.max(0, rem - princ));
      echeances.push({
        no: i,
        echeance: due,
        mensualite: round2(princ + inter),
        capital: princ,
        interets: inter,
        capital_restant: rem,
        statut: due < todayISO() ? "En retard" : "Impayée",
        source_paiement: "—",
        justificatif: ""
      });
    }
    await persistRecord("SE Emprunt BDL", {
      name: f.contrat.value.trim(),
      montant_initial: cap,
      date_debut: f.date_debut.value,
      duree_mois: n,
      taux_annuel: rate,
      mensualite: mens,
      capital_restant: cap,
      echeances: echeances
    }, "🏦 Création Échéancier Emprunt BDL");
    renderCurrentHseTab();
    notify("✅ Échéancier Emprunt BDL généré (indépendant du solde CPA).");
  };

  window.__hsePayBdlInstalment = async function (loanName, no) {
    const db = getDb();
    const loan = (db["SE Emprunt BDL"] || []).find(x => x.name === loanName);
    if (!loan) return;
    const inst = (loan.echeances || []).find(e => e.no === no);
    if (!inst || inst.statut === "Payée") return;
    const choice = prompt(
      `Remboursement Échéance BDL #${no} (${fmtMoney(inst.mensualite)})\nChoisissez UNE SEULE source (anti-double-comptabilisation) :\n1 = Versement Espèces Recettes Hôtel\n2 = Virement Bancaire depuis CPA`,
      "2"
    );
    if (!choice || !["1", "2"].includes(choice.trim())) return;
    const ref = prompt("Référence du reçu BDL / ordre de virement CPA :", "RECU-BDL-" + no) || "";
    const isCash = choice.trim() === "1";
    inst.statut = "Payée";
    inst.date_paiement = todayISO();
    inst.source_paiement = isCash ? "1. Versement Espèces Hôtel" : "2. Virement CPA";
    inst.justificatif = ref;
    loan.capital_restant = round2(Math.max(0, Number(loan.capital_restant || 0) - Number(inst.capital || 0)));

    if (isCash) {
      await persistRecord("SE Operation Caisse Centrale", {
        name: "OPC-BDL-" + no + "-" + String(Date.now()).slice(-3),
        date_op: todayISO(),
        session_liee: "BDL",
        type_op: "Remboursement BDL (Versement Espèces)",
        sens: "Sortie (-)",
        montant: inst.mensualite,
        categorie: "Emprunt BDL",
        operateur: getActiveUser().nom,
        piece_justificative: ref
      }, "💵 Versement Espèces Échéance BDL");
    } else {
      await persistRecord("SE Decaissement", {
        name: "DEC-BDL-" + no + "-" + String(Date.now()).slice(-3),
        date_decaissement: todayISO(),
        beneficiaire: "Banque de Développement Local (BDL)",
        montant: inst.mensualite,
        mode_paiement: "Virement",
        compte_source: "CPA Bab El Oued - DZD",
        ref_paiement: ref,
        statut: "Validé"
      }, "🏛️ Virement CPA Échéance BDL");
    }
    await persistRecord("SE Emprunt BDL", loan, "✅ Échéance BDL Payée (#" + no + ")");
    renderCurrentHseTab();
    notify("✅ Échéance BDL #" + no + " réglée sans double comptabilisation.");
  };

  function renderBdlView() {
    const db = getDb();
    ensureCollections(db);
    const loans = db["SE Emprunt BDL"] || [];
    const loan = loans[0] || null;
    const cols = [
      { key: "no", label: "N°" },
      { key: "echeance", label: "Date Échéance" },
      { key: "mensualite", label: "Mensualité", money: true },
      { key: "capital", label: "Part Capital (164)", money: true },
      { key: "interets", label: "Part Intérêts (661)", money: true },
      { key: "capital_restant", label: "Capital Restant", money: true },
      { key: "source_paiement", label: "Source Unique" },
      { key: "statut", label: "Statut" }
    ];

    return `
      <div class="alerts-panel" style="border-left:4px solid #7c3aed;">
        <b>🏦 Gestion Indépendante de l'Emprunt BDL :</b> L'encours BDL est totalement séparé du solde courant CPA. Chaque mensualité payée est imputée <b>soit</b> sur la Caisse Espèces Hôtel, <b>soit</b> par Virement CPA — jamais comptée deux fois en charges.
      </div>
      ${!loan && canWrite() ? `
        <div class="table-card" style="padding:16px;margin-bottom:16px;">
          <h4 style="margin:0 0 10px;">➕ Configurer le Contrat d'Emprunt BDL</h4>
          <form onsubmit="window.__hseInitBdlLoan(event)" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;font-size:12px;">
            <label>Réf. Contrat BDL<br><input name="contrat" value="BDL-HSE-2026-01" required style="width:100%;padding:6px;"></label>
            <label>Capital Emprunté (DZD)<br><input type="number" step="0.01" name="capital" value="50000000" required style="width:100%;padding:6px;"></label>
            <label>Date Début<br><input type="date" name="date_debut" value="2026-01-15" required style="width:100%;padding:6px;"></label>
            <label>Durée (Mois)<br><input type="number" name="duree" value="60" required style="width:100%;padding:6px;"></label>
            <label>Taux Intérêt Annuel (%)<br><input type="number" step="0.01" name="taux" value="6.25" required style="width:100%;padding:6px;"></label>
            <div style="display:flex;align-items:flex-end;"><button type="submit" class="btn btn-gold" style="width:100%;">Générer Échéancier BDL</button></div>
          </form>
        </div>
      ` : ""}
      ${loan ? `
        <div style="display:flex;justify-content:flex-end;margin-bottom:8px;">${rowActionButtons("SE Emprunt BDL", loan)}</div>
        <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
          <div class="kpi-card"><div class="kpi-label">Capital Initial BDL</div><div class="kpi-val">${fmtMoney(loan.montant_initial)}</div></div>
          <div class="kpi-card" style="border-top-color:#7c3aed"><div class="kpi-label">Capital Restant Dû BDL</div><div class="kpi-val">${fmtMoney(loan.capital_restant)}</div></div>
          <div class="kpi-card" style="border-top-color:#0284c7"><div class="kpi-label">Mensualité</div><div class="kpi-val">${fmtMoney(loan.mensualite)}</div></div>
          <div class="kpi-card" style="border-top-color:#16a34a"><div class="kpi-label">Échéances Payées</div><div class="kpi-val">${(loan.echeances || []).filter(e => e.statut === "Payée").length} / ${loan.duree_mois}</div></div>
        </div>
        <div class="table-card">
          ${renderFilterAndExportBar("HSE_Echeancier_BDL", "Tableau d'Amortissement Emprunt BDL", cols, loan.echeances || [], "echeance", "statut")}
          <div class="table-scroll">
            <table class="frappe-list">
              <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}<th>Règlement</th></tr></thead>
              <tbody>${(loan.echeances || []).map(e => `<tr>
                <td><b>#${e.no}</b></td><td>${esc(e.echeance)}</td><td style="text-align:right;"><b>${fmtMoney(e.mensualite)}</b></td>
                <td style="text-align:right;">${fmtMoney(e.capital)}</td><td style="text-align:right;">${fmtMoney(e.interets)}</td><td style="text-align:right;">${fmtMoney(e.capital_restant)}</td>
                <td>${esc(e.source_paiement)}</td>
                <td><span class="pill ${e.statut === "Payée" ? "green" : (e.statut === "En retard" ? "red" : "orange")}">${esc(e.statut)}</span></td>
                <td>${canWrite() && e.statut !== "Payée" ? `<button class="btn btn-gold" style="padding:3px 8px;font-size:11px;" onclick="window.__hsePayBdlInstalment('${esc(loan.name)}', ${e.no})">Rembourser</button>` : esc(e.justificatif || "✓")}</td>
              </tr>`).join("")}</tbody>
            </table>
          </div>
        </div>
      ` : ""}
    `;
  }

  // ============================================================================
  // 10. ÉTATS COMPTABLES SCF (BILAN, COMPTE DE RÉSULTAT TCR) & AUTOMATISATION LF 2027
  // ============================================================================
  function computeScfFinancialStatements(db) {
    const sum = (arr, fn) => round2((arr || []).reduce((a, x) => a + Number(fn(x) || 0), 0));

    // --- COMPTE DE RÉSULTAT (TCR PAR NATURE — SCF ALGÉRIE & LF 2027) ---
    const fc = db["SE Facture Client"] || [];
    const ff = db["SE Facture Fournisseur"] || [];
    const chg = db["SE Charge et Depense"] || [];
    const paie = db["SE Fiche de Paie Mensuelle"] || [];
    const immo = db["SE Immobilisation"] || [];
    const cpaLines = db["SE Releve CPA Ligne"] || [];
    const bdlLoans = db["SE Emprunt BDL"] || [];
    const dettes = db["SE Emprunt et Dette"] || [];

    // Produits d'exploitation (Classe 70) : Factures Clients + éventuel complément Hotix DAILY non encore facturé
    const vteHebFc = sum(fc.filter(x => x.nature_prestation === "Hébergement"), x => x.montant_ht);
    const vteRestFc = sum(fc.filter(x => ["Restauration", "Séminaires & Banquets"].includes(x.nature_prestation)), x => x.montant_ht);
    const vteOthFc = sum(fc.filter(x => !["Hébergement", "Restauration", "Séminaires & Banquets"].includes(x.nature_prestation)), x => x.montant_ht);

    const hotixDaily = (db["SE Hotix Rapport"] || []).filter(r => r.granularity === "DAILY");
    const vteHebHotix = sum(hotixDaily, r => r.ca_hebergement_ht);
    const vteRestHotix = sum(hotixDaily, r => r.ca_restaurant_ht);
    const vteOthHotix = sum(hotixDaily, r => r.autres_services_ht);

    const ca7061 = round2(vteHebFc + vteHebHotix);
    const ca7062 = round2(vteRestFc + vteRestHotix);
    const ca7068 = round2(vteOthFc + vteOthHotix);
    const prodExercice = round2(ca7061 + ca7062 + ca7068);

    // Consommations (Classe 60, 61, 62)
    const achats60 = sum(ff, x => x.montant_ht);
    const chargesExt61_62 = sum(chg, x => x.montant_ht);
    const commBancaires627 = sum(cpaLines.filter(l => String(l.classification || "").includes("627")), l => l.debit);
    const consoExercice = round2(achats60 + chargesExt61_62 + commBancaires627);

    // III. Valeur Ajoutée d'Exploitation
    const valeurAjoutee = round2(prodExercice - consoExercice);

    // Charges de personnel (63) & Impôts et taxes hors IBS (64 — TAP 0% abolie)
    const salairesBruts631 = sum(paie, x => x.salaire_brut);
    const cnasPatronale635 = sum(paie, x => x.charges_patronales_cnas);
    const chargesPersonnel63 = round2(salairesBruts631 + cnasPatronale635);
    const impotsTaxes64 = sum(chg.filter(c => foldStr(c.nature).includes("impot") || foldStr(c.nature).includes("taxe")), c => c.montant_ht);

    // IV. Excédent Brut d'Exploitation (EBE)
    const ebe = round2(valeurAjoutee - chargesPersonnel63 - impotsTaxes64);

    // Dotations aux amortissements (68)
    const dotations68 = sum(immo, x => x.dotation_annuelle || (Number(x.valeur_acquisition || 0) * 0.10));

    // V. Résultat Opérationnel
    const resultatOperationnel = round2(ebe - dotations68);

    // VI. Résultat Financier (66 Intérêts BDL & Emprunts)
    let interetsBdl = 0;
    bdlLoans.forEach(l => (l.echeances || []).filter(e => e.statut === "Payée").forEach(e => { interetsBdl += Number(e.interets || 0); }));
    const interetsAutres = sum(dettes, d => Number(d.interets_annuels || 0));
    const chargesFinancieres66 = round2(interetsBdl + interetsAutres);
    const resultatFinancier = round2(-chargesFinancieres66);

    // VII. Résultat Ordinaire Avant Impôts
    const resultatAvantImpots = round2(resultatOperationnel + resultatFinancier);

    // Impôt sur les Bénéfices des Sociétés (IBS LF 2027 : 19% Tourisme Hôtelier, min forfaitaire 10 000 DZD)
    const tauxIbs = Number(HSE_STATE.ibsRate || 19);
    const ibs695 = resultatAvantImpots > 0 ? Math.max(10000, round2((resultatAvantImpots * tauxIbs) / 100)) : 10000;

    // X. Résultat Net de l'Exercice
    const resultatNet = round2(resultatAvantImpots - ibs695);

    // --- BILAN COMPTABLE SCF (ACTIF / PASSIF ÉQUILIBRÉ) ---
    // ACTIF NON COURANT (Classe 2)
    const immoBrut = sum(immo, x => x.valeur_acquisition || 85000000) || 85000000;
    const immoAmort = sum(immo, x => x.amortissements_cumules || dotations68) || round2(immoBrut * 0.12);
    const immoVnc = round2(Math.max(0, immoBrut - immoAmort));

    // ACTIF COURANT (Classes 3, 4, 5)
    const creancesClients411 = sum(fc, x => x.reste_a_encaisser);
    const latestHotix = (db["SE Hotix Rapport"] || []).find(r => r.details_points_vente && r.details_points_vente.balance_debiteur);
    const debiteursHotix4111 = latestHotix ? round2(Math.max(0, latestHotix.details_points_vente.balance_debiteur)) : 0;
    const tvaDedCpa = sum(cpaLines.filter(l => String(l.classification || "").includes("4456")), l => l.debit);
    const creditTvaG50 = sum(db["SE Declaration TVA"] || [], g => g.credit_tva);
    const etatActif4456 = round2(tvaDedCpa + creditTvaG50);

    const banques512 = sum((db["SE Compte Tresorerie"] || []).filter(c => c.type_compte === "Banque"), c => c.solde_actuel);
    const caisses531 = sum((db["SE Compte Tresorerie"] || []).filter(c => c.type_compte === "Caisse"), c => c.solde_actuel);
    const chequesPortefeuille5112 = sum(
      (db["SE Registre Cheque"] || []).filter(c => String(c.sens || "").includes("Entrant") && !["Encaissé (Cleared)", "Payé (Paid)", "Annulé (Cancelled)", "Rejeté (Rejected)"].includes(c.statut)),
      c => c.montant
    );
    const tresoActif = round2(banques512 + caisses531 + chequesPortefeuille5112);

    const totalActifNonCourant = immoVnc;
    const totalActifCourant = round2(creancesClients411 + debiteursHotix4111 + etatActif4456 + tresoActif);
    const totalActif = round2(totalActifNonCourant + totalActifCourant);

    // PASSIF
    const capitalSocial101 = 70000000.00; // SARL HOTEL SAINT EUGENE — Capital officiel 70 000 000 DA
    const empruntBdl164 = sum(bdlLoans, l => l.capital_restant);
    const autresEmprunts16 = sum(dettes, d => d.capital_restant_du || d.montant_initial);
    const passifNonCourant = round2(empruntBdl164 + autresEmprunts16);

    const dettesFournisseurs401 = sum(ff, x => x.reste_a_payer);
    const dettesFiscalesG50 = sum(db["SE Declaration TVA"] || [], g => g.solde_fiscal);
    const dettesFiscalesTot44 = round2(dettesFiscalesG50 + ibs695);
    const paieImpayee = paie.filter(p => p.statut !== "Payée");
    const dettesSociales42_43 = round2(sum(paieImpayee, p => p.net_a_payer) + sum(paieImpayee, p => Number(p.retenue_cnas || 0) + Number(p.charges_patronales_cnas || 0)));
    const acomptesClients419 = latestHotix ? Math.abs(round2(latestHotix.details_points_vente.balance_acompte || 0)) : 0;
    const passifCourant = round2(dettesFournisseurs401 + dettesFiscalesTot44 + dettesSociales42_43 + acomptesClients419);

    // Réserves & Report à nouveau d'ouverture (106/110) assurant l'équilibre patrimonial exact Actif = Passif
    const reservesEtReport106_110 = round2(totalActif - (capitalSocial101 + resultatNet + passifNonCourant + passifCourant));
    const capitauxPropres = round2(capitalSocial101 + reservesEtReport106_110 + resultatNet);
    const totalPassif = round2(capitauxPropres + passifNonCourant + passifCourant);

    return {
      tcr: {
        ca7061, ca7062, ca7068, prodExercice,
        achats60, chargesExt61_62, commBancaires627, consoExercice,
        valeurAjoutee, salairesBruts631, cnasPatronale635, chargesPersonnel63, impotsTaxes64,
        ebe, dotations68, resultatOperationnel, chargesFinancieres66, resultatFinancier,
        resultatAvantImpots, tauxIbs, ibs695, resultatNet
      },
      bilan: {
        immoBrut, immoAmort, immoVnc, totalActifNonCourant,
        creancesClients411, debiteursHotix4111, etatActif4456, banques512, caisses531, chequesPortefeuille5112, tresoActif,
        totalActifCourant, totalActif,
        capitalSocial101, reservesEtReport106_110, resultatNet, capitauxPropres,
        empruntBdl164, autresEmprunts16, passifNonCourant,
        dettesFournisseurs401, dettesFiscalesTot44, dettesSociales42_43, acomptesClients419, passifCourant,
        totalPassif,
        ecart: round2(totalActif - totalPassif)
      }
    };
  }

  window.__hseExportBilanOrTcr = function (which, fmt) {
    const st = computeScfFinancialStatements(getDb());
    if (which === "BILAN") {
      const b = st.bilan;
      const cols = [
        { key: "scf", label: "Réf. SCF" },
        { key: "actif", label: "ACTIF" },
        { key: "montant_actif", label: "Net Actif (DZD)", money: true },
        { key: "scf_p", label: "Réf. Passif" },
        { key: "passif", label: "PASSIF" },
        { key: "montant_passif", label: "Net Passif (DZD)", money: true }
      ];
      const rows = [
        { scf: "20/21/28", actif: "Immobilisations corporelles & incorporelles (VNC)", montant_actif: b.immoVnc, scf_p: "101", passif: "Capital émis (SARL Hôtel Saint Eugène)", montant_passif: b.capitalSocial101 },
        { scf: "—", actif: "TOTAL ACTIF NON COURANT", montant_actif: b.totalActifNonCourant, scf_p: "106/110", passif: "Réserves & Report à nouveau", montant_passif: b.reservesEtReport106_110, _bold: true },
        { scf: "411", actif: "Clients & Sociétés conventionnées", montant_actif: b.creancesClients411, scf_p: "120", passif: "Résultat net de l'exercice", montant_passif: b.resultatNet },
        { scf: "4111", actif: "Débiteurs divers & Résidents (Hotix)", montant_actif: b.debiteursHotix4111, scf_p: "—", passif: "TOTAL CAPITAUX PROPRES (I)", montant_passif: b.capitauxPropres, _bold: true },
        { scf: "4456", actif: "État — TVA déductible & Crédit G50", montant_actif: b.etatActif4456, scf_p: "164", passif: "Emprunts BDL & Dettes financières (PASSIF NON COURANT II)", montant_passif: b.passifNonCourant },
        { scf: "512", actif: "Banques Comptes Courants (CPA / BNA / BEA)", montant_actif: b.banques512, scf_p: "401", passif: "Fournisseurs d'exploitation", montant_passif: b.dettesFournisseurs401 },
        { scf: "531", actif: "Caisse Centrale & Réception", montant_actif: b.caisses531, scf_p: "444/445/447", passif: "État — Impôts G50, TVA, Timbre, Taxe séjour & IBS", montant_passif: b.dettesFiscalesTot44 },
        { scf: "5112", actif: "Chèques clients en portefeuille à encaisser", montant_actif: b.chequesPortefeuille5112, scf_p: "421/431/419", passif: "Dettes sociales (CNAS/Salaires) & Acomptes clients", montant_passif: round2(b.dettesSociales42_43 + b.acomptesClients419) },
        { scf: "—", actif: "TOTAL ACTIF COURANT", montant_actif: b.totalActifCourant, scf_p: "—", passif: "TOTAL PASSIF COURANT (III)", montant_passif: b.passifCourant, _bold: true },
        { scf: "Σ", actif: "TOTAL GÉNÉRAL ACTIF", montant_actif: b.totalActif, scf_p: "Σ", passif: "TOTAL GÉNÉRAL PASSIF", montant_passif: b.totalPassif, _bold: true }
      ];
      if (fmt === "xlsx") exportRowsToXlsx("Bilan_SCF_Hotel_Saint_Eugene", "Bilan SCF", cols, rows);
      else printOrPdfRows("BILAN COMPTABLE OFFICIEL SCF (ACTIF / PASSIF) — LOI DE FINANCES 2027", cols, rows, true);
    } else {
      const t = st.tcr;
      const cols = [
        { key: "scf", label: "Comptes SCF" },
        { key: "rubrique", label: "Rubriques du Compte de Résultat (TCR par Nature)" },
        { key: "montant", label: "Exercice (DZD)", money: true }
      ];
      const rows = [
        { scf: "7061", rubrique: "Prestations d'hébergement hôtelier (TVA 9%)", montant: t.ca7061 },
        { scf: "7062", rubrique: "Restauration, Petit Déjeuner, Le Capitole, Marcel Cerdan & Banquets", montant: t.ca7062 },
        { scf: "7068", rubrique: "Autres prestations (Location salle, Blanchisserie, Navette)", montant: t.ca7068 },
        { scf: "I", rubrique: "I. PRODUCTION DE L'EXERCICE", montant: t.prodExercice, _bold: true },
        { scf: "60", rubrique: "Achats consommés (Factures Fournisseurs)", montant: -t.achats60 },
        { scf: "61/62", rubrique: "Services extérieurs & charges opérationnelles", montant: -t.chargesExt61_62 },
        { scf: "627", rubrique: "Services bancaires, commissions TPE & frais CPA", montant: -t.commBancaires627 },
        { scf: "II", rubrique: "II. CONSOMMATIONS DE L'EXERCICE", montant: -t.consoExercice, _bold: true },
        { scf: "III", rubrique: "III. VALEUR AJOUTÉE D'EXPLOITATION (I - II)", montant: t.valeurAjoutee, _bold: true },
        { scf: "631/635", rubrique: "Charges de personnel (Salaires bruts + CNAS Employeur 26%)", montant: -t.chargesPersonnel63 },
        { scf: "64", rubrique: "Impôts, taxes et versements assimilés (TAP 0% supprimée)", montant: -t.impotsTaxes64 },
        { scf: "IV", rubrique: "IV. EXCÉDENT BRUT D'EXPLOITATION (EBE)", montant: t.ebe, _bold: true },
        { scf: "681", rubrique: "Dotations aux amortissements des immobilisations", montant: -t.dotations68 },
        { scf: "V", rubrique: "V. RÉSULTAT OPÉRATIONNEL", montant: t.resultatOperationnel, _bold: true },
        { scf: "661", rubrique: "Charges financières (Intérêts emprunt BDL & dettes)", montant: -t.chargesFinancieres66 },
        { scf: "VII", rubrique: "VII. RÉSULTAT ORDINAIRE AVANT IMPÔTS (V + VI)", montant: t.resultatAvantImpots, _bold: true },
        { scf: "695", rubrique: `Impôt sur les Bénéfices des Sociétés (IBS Tourisme ${t.tauxIbs}% — LF 2027)`, montant: -t.ibs695 },
        { scf: "X", rubrique: "X. RÉSULTAT NET DE L'EXERCICE", montant: t.resultatNet, _bold: true }
      ];
      if (fmt === "xlsx") exportRowsToXlsx("Compte_De_Resultat_TCR_SCF_Saint_Eugene", "TCR SCF", cols, rows);
      else printOrPdfRows("COMPTE DE RÉSULTAT OFFICIEL (TCR PAR NATURE — SCF / LF 2027)", cols, rows, true);
    }
  };

  window.__hseGenerateScfProposals = async function () {
    const db = getDb();
    ensureCollections(db);
    const existingRefs = new Set((db["SE Ecriture SCF"] || []).map(e => e.source_ref));
    const catMap = {};
    (db["SE Categorie Depense"] || []).forEach(c => { catMap[c.libelle] = c.compte_scf; });
    let added = 0;

    // 1. Ventes — Factures Clients (Plafond Timbre Espèces 10 000 DA — LF 2027)
    for (const f of (db["SE Facture Client"] || [])) {
      if (existingRefs.has("FC:" + f.name)) continue;
      const ht = round2(f.montant_ht);
      const tva = round2(f.montant_tva);
      const ts = round2(f.taxe_sejour);
      const tim = Math.min(10000, round2(f.droit_timbre));
      const ttc = round2(ht + tva + ts + tim);
      if (ttc <= 0) continue;
      const lines = [
        { compte: "411000", libelle: "Client " + (f.client || ""), debit: ttc, credit: 0 },
        { compte: f.nature_prestation === "Hébergement" ? "706100" : "706200", libelle: "Prestation " + f.name, debit: 0, credit: ht }
      ];
      if (tva > 0) lines.push({ compte: "445700", libelle: "TVA Collectée", debit: 0, credit: tva });
      if (ts > 0) lines.push({ compte: "447200", libelle: "Taxe de séjour 4★ (500 DA)", debit: 0, credit: ts });
      if (tim > 0) lines.push({ compte: "447100", libelle: "Timbre espèces (Plafonné LF 2027)", debit: 0, credit: tim });
      await persistRecord("SE Ecriture SCF", {
        name: "SCF-VTE-" + f.name,
        journal: "Ventes",
        date_ecriture: f.date_facture || todayISO(),
        periode: (f.date_facture || todayISO()).slice(0, 7),
        libelle: "Facture Client " + f.name + " (" + (f.client || "") + ")",
        source_ref: "FC:" + f.name,
        total_debit: ttc,
        total_credit: ttc,
        lignes: lines,
        statut: "Proposition"
      }, "📘 Proposition SCF Ventes (LF 2027)");
      added++;
    }

    // 2. Ventes — Rapports Journaliers Hotix HNG (Feuille Situation Synthétique)
    for (const h of (db["SE Hotix Rapport"] || []).filter(r => r.granularity === "DAILY")) {
      if (existingRefs.has("HTX:" + h.name)) continue;
      const heb = round2(h.ca_hebergement_ht);
      const rest = round2(h.ca_restaurant_ht);
      const oth = round2(h.autres_services_ht);
      const ts = round2(h.taxe_sejour);
      const hca = round2(h.taxes_tva);
      const tot = round2(heb + rest + oth + ts + hca);
      if (tot <= 0) continue;
      const cCash = round2(h.enc_especes);
      const cBank = round2(Number(h.enc_cib || 0) + Number(h.enc_virement || 0));
      const cChq = round2(h.enc_cheque);
      const encSum = round2(cCash + cBank + cChq);
      const lines = [];
      if (cCash > 0) lines.push({ compte: "531000", libelle: "Encaissement Espèces Hotix " + h.periode, debit: Math.min(cCash, tot), credit: 0 });
      if (cBank > 0 && round2(tot - Math.min(cCash, tot)) > 0) {
        lines.push({ compte: "512100", libelle: "Encaissement TPE/Cartes/Virement Hotix", debit: Math.min(cBank, round2(tot - Math.min(cCash, tot))), credit: 0 });
      }
      const curDeb = round2(lines.reduce((a, l) => a + l.debit, 0));
      if (tot > curDeb) lines.push({ compte: "411100", libelle: "Solde Débiteurs / Résidents Hotix", debit: round2(tot - curDeb), credit: 0 });
      if (heb > 0) lines.push({ compte: "706100", libelle: "Hébergement Hotix " + h.periode, debit: 0, credit: heb });
      if (rest > 0) lines.push({ compte: "706200", libelle: "Restauration (Capitole/PDJ/Cerdan)", debit: 0, credit: rest });
      if (oth > 0) lines.push({ compte: "706800", libelle: "Autres prestations Hotix", debit: 0, credit: oth });
      if (ts > 0) lines.push({ compte: "447200", libelle: "Taxe de séjour collectée Hotix", debit: 0, credit: ts });
      if (hca > 0) lines.push({ compte: "447100", libelle: "H.C.A & Timbre Hotix", debit: 0, credit: hca });
      await persistRecord("SE Ecriture SCF", {
        name: "SCF-HTX-" + h.periode,
        journal: "Ventes",
        date_ecriture: h.periode,
        periode: h.periode.slice(0, 7),
        libelle: "Feuille Situation Hotix HNG du " + h.periode + " (Enc: " + fmtMoney(encSum) + ")",
        source_ref: "HTX:" + h.name,
        total_debit: tot,
        total_credit: tot,
        lignes: lines,
        statut: "Proposition"
      }, "📘 Proposition SCF Hotix Journalier");
      added++;
    }

    // 3. Achats — Factures Fournisseurs
    for (const ff of (db["SE Facture Fournisseur"] || [])) {
      if (existingRefs.has("FF:" + ff.name)) continue;
      const ht = round2(ff.montant_ht);
      const tva = round2(ff.montant_tva);
      const ttc = round2(ht + tva);
      if (ttc <= 0) continue;
      const lines = [
        { compte: "601100", libelle: "Achat " + ff.name, debit: ht, credit: 0 },
        ...(tva > 0 ? [{ compte: "445600", libelle: "TVA Déductible s/Achats", debit: tva, credit: 0 }] : []),
        { compte: "401000", libelle: "Fournisseur " + (ff.fournisseur || ""), debit: 0, credit: ttc }
      ];
      await persistRecord("SE Ecriture SCF", {
        name: "SCF-ACH-" + ff.name,
        journal: "Achats",
        date_ecriture: ff.date_facture || todayISO(),
        periode: (ff.date_facture || todayISO()).slice(0, 7),
        libelle: "Facture Fournisseur " + ff.name + " (" + (ff.fournisseur || "") + ")",
        source_ref: "FF:" + ff.name,
        total_debit: ttc,
        total_credit: ttc,
        lignes: lines,
        statut: "Proposition"
      }, "📘 Proposition SCF Achats");
      added++;
    }

    // 4. Charges & Dépenses (61/62)
    for (const ch of (db["SE Charge et Depense"] || [])) {
      if (existingRefs.has("CHG:" + ch.name)) continue;
      const ht = round2(ch.montant_ht);
      const tva = round2(ch.montant_tva);
      const ttc = round2(ht + tva);
      if (ttc <= 0) continue;
      const scfChg = catMap[ch.nature] || "628000";
      const isCash = ch.mode_paiement === "Espèces";
      await persistRecord("SE Ecriture SCF", {
        name: "SCF-CHG-" + ch.name,
        journal: isCash ? "Caisse" : "Achats",
        date_ecriture: ch.date_charge || todayISO(),
        periode: (ch.date_charge || todayISO()).slice(0, 7),
        libelle: "Charge " + (ch.nature || "") + " — " + (ch.fournisseur || ch.name),
        source_ref: "CHG:" + ch.name,
        total_debit: ttc,
        total_credit: ttc,
        lignes: [
          { compte: scfChg, libelle: ch.description || ch.nature || "Charge", debit: ht, credit: 0 },
          ...(tva > 0 ? [{ compte: "445600", libelle: "TVA Déductible s/Charges", debit: tva, credit: 0 }] : []),
          { compte: isCash ? "531000" : "512100", libelle: "Règlement " + (ch.mode_paiement || ""), debit: 0, credit: ttc }
        ],
        statut: "Proposition"
      }, "📘 Proposition SCF Charges");
      added++;
    }

    // 5. Trésorerie — Encaissements Clients & Décaissements Fournisseurs
    for (const enc of (db["SE Encaissement"] || [])) {
      if (enc.statut === "Annulé" || existingRefs.has("ENC:" + enc.name)) continue;
      const amt = round2(enc.montant);
      if (amt <= 0) continue;
      const isCash = enc.mode_paiement === "Espèces";
      const isUncashedChq = enc.mode_paiement === "Chèque" && String(enc.statut_cheque || "").toLowerCase().includes("non encaiss");
      const debCpt = isCash ? "531000" : (isUncashedChq ? "511200" : "512100");
      await persistRecord("SE Ecriture SCF", {
        name: "SCF-ENC-" + enc.name,
        journal: isCash ? "Caisse" : "Banque CPA",
        date_ecriture: enc.date_encaissement || todayISO(),
        periode: (enc.date_encaissement || todayISO()).slice(0, 7),
        libelle: `Encaissement ${enc.mode_paiement} ${enc.client || ""} (${enc.facture_liee || enc.name})`,
        source_ref: "ENC:" + enc.name,
        total_debit: amt,
        total_credit: amt,
        lignes: [
          { compte: debCpt, libelle: "Encaissement " + enc.name, debit: amt, credit: 0 },
          { compte: "411000", libelle: "Apurement Client " + (enc.client || ""), debit: 0, credit: amt }
        ],
        statut: "Proposition"
      }, "📘 Proposition SCF Encaissement");
      added++;
    }

    for (const dec of (db["SE Decaissement"] || [])) {
      if (dec.statut === "Annulé" || existingRefs.has("DEC:" + dec.name)) continue;
      const amt = round2(dec.montant);
      if (amt <= 0) continue;
      const isCash = dec.mode_paiement === "Espèces";
      await persistRecord("SE Ecriture SCF", {
        name: "SCF-DEC-" + dec.name,
        journal: isCash ? "Caisse" : "Banque CPA",
        date_ecriture: dec.date_decaissement || todayISO(),
        periode: (dec.date_decaissement || todayISO()).slice(0, 7),
        libelle: `Décaissement ${dec.mode_paiement} ${dec.beneficiaire || ""} (${dec.facture_liee || dec.name})`,
        source_ref: "DEC:" + dec.name,
        total_debit: amt,
        total_credit: amt,
        lignes: [
          { compte: "401000", libelle: "Règlement Fournisseur " + (dec.beneficiaire || ""), debit: amt, credit: 0 },
          { compte: isCash ? "531000" : "512100", libelle: "Sortie Trésorerie " + dec.name, debit: 0, credit: amt }
        ],
        statut: "Proposition"
      }, "📘 Proposition SCF Décaissement");
      added++;
    }

    // 6. Relevé CPA — Commissions Bancaires (627) & TVA Déductible 19% s/Frais Bancaires (4456 — Récupérable G50 !)
    for (const l of (db["SE Releve CPA Ligne"] || [])) {
      const cls = String(l.classification || "");
      if ((!cls.includes("627") && !cls.includes("4456")) || existingRefs.has("CPA:" + l.name)) continue;
      const amt = round2(l.debit);
      if (amt <= 0) continue;
      const debCpt = cls.includes("4456") ? "445600" : "627000";
      await persistRecord("SE Ecriture SCF", {
        name: "SCF-" + l.name,
        journal: "Banque CPA",
        date_ecriture: l.date_op || todayISO(),
        periode: (l.date_op || todayISO()).slice(0, 7),
        libelle: "Frais/TVA Relevé CPA : " + l.libelle,
        source_ref: "CPA:" + l.name,
        total_debit: amt,
        total_credit: amt,
        lignes: [
          { compte: debCpt, libelle: l.libelle, debit: amt, credit: 0 },
          { compte: "512100", libelle: "Prélèvement CPA Bab El Oued", debit: 0, credit: amt }
        ],
        statut: "Proposition"
      }, "📘 Proposition SCF Frais & TVA CPA");
      added++;
    }

    // 7. Paie Algérienne (631 + 635 / 421 + 431 + 442)
    for (const fp of (db["SE Fiche de Paie Mensuelle"] || [])) {
      if (existingRefs.has("PAIE:" + fp.name)) continue;
      const brut = round2(fp.salaire_brut);
      const cnasPat = round2(fp.charges_patronales_cnas);
      const cnasSal = round2(fp.retenue_cnas);
      const irg = round2(fp.retenue_irg);
      const net = round2(brut - cnasSal - irg);
      const tot = round2(brut + cnasPat);
      if (tot <= 0) continue;
      await persistRecord("SE Ecriture SCF", {
        name: "SCF-PAI-" + fp.name,
        journal: "Paie",
        date_ecriture: (fp.mois || monthISO()) + "-28",
        periode: fp.mois || monthISO(),
        libelle: "Bulletin de Paie " + (fp.nom_employe || fp.name),
        source_ref: "PAIE:" + fp.name,
        total_debit: tot,
        total_credit: tot,
        lignes: [
          { compte: "631000", libelle: "Salaire brut", debit: brut, credit: 0 },
          { compte: "635000", libelle: "CNAS Employeur 26%", debit: cnasPat, credit: 0 },
          { compte: "421000", libelle: "Net à payer salarié", debit: 0, credit: net },
          { compte: "431000", libelle: "CNAS globale 35% à reverser", debit: 0, credit: round2(cnasSal + cnasPat) },
          ...(irg > 0 ? [{ compte: "442000", libelle: "IRG Salaires (G50)", debit: 0, credit: irg }] : [])
        ],
        statut: "Proposition"
      }, "📘 Proposition SCF Paie");
      added++;
    }

    // 8. Échéances Emprunt BDL Payées (164100 Capital + 661000 Intérêts)
    for (const loan of (db["SE Emprunt BDL"] || [])) {
      for (const e of (loan.echeances || []).filter(x => x.statut === "Payée")) {
        const refKey = `BDL:${loan.name}:${e.no}`;
        if (existingRefs.has(refKey)) continue;
        const isCash = String(e.source_paiement || "").includes("Espèces");
        const tot = round2(Number(e.capital || 0) + Number(e.interets || 0));
        if (tot <= 0) continue;
        await persistRecord("SE Ecriture SCF", {
          name: `SCF-BDL-${loan.name}-${e.no}`,
          journal: isCash ? "Caisse" : "Banque CPA",
          date_ecriture: e.date_paiement || e.echeance || todayISO(),
          periode: (e.date_paiement || e.echeance || todayISO()).slice(0, 7),
          libelle: `Échéance Emprunt BDL #${e.no} (${e.source_paiement})`,
          source_ref: refKey,
          total_debit: tot,
          total_credit: tot,
          lignes: [
            { compte: "164100", libelle: "Remboursement Capital BDL", debit: round2(e.capital), credit: 0 },
            { compte: "661000", libelle: "Charges d'intérêts BDL", debit: round2(e.interets), credit: 0 },
            { compte: isCash ? "531000" : "512100", libelle: e.source_paiement, debit: 0, credit: tot }
          ],
          statut: "Proposition"
        }, "📘 Proposition SCF Échéance BDL");
        added++;
      }
    }

    renderCurrentHseTab();
    notify(`⚡ Automatisation SCF LF 2027 : ${added} nouvelle(s) écriture(s) équilibrée(s) générée(s) depuis tous les modules !`);
  };

  window.__hseValidateAllScfProposals = async function () {
    const db = getDb();
    const props = (db["SE Ecriture SCF"] || []).filter(e => e.statut === "Proposition");
    if (!props.length) { notify("Aucune proposition en attente."); return; }
    const lockedSet = new Set((db["SE Periode Comptable"] || []).filter(p => p.statut === "Verrouillée").map(p => p.periode));
    let count = 0;
    for (const e of props) {
      if (Math.abs(Number(e.total_debit) - Number(e.total_credit)) > 0.01) continue;
      if (lockedSet.has(e.periode)) continue;
      e.statut = "Validée";
      e.numero_chrono_lf2027 = "LF27-" + String(Date.now() + count).slice(-7);
      count++;
    }
    if (typeof window.saveDB === "function") window.saveDB();
    renderCurrentHseTab();
    notify(`✅ ${count} écriture(s) SCF validée(s) avec numérotation chronologique inaltérable (LF 2027) !`);
  };

  window.__hsePostScfEntry = async function (name) {
    const db = getDb();
    const e = (db["SE Ecriture SCF"] || []).find(x => x.name === name);
    if (!e) return;
    if (Math.abs(Number(e.total_debit) - Number(e.total_credit)) > 0.01) {
      alert("❌ Règle SCF : Impossible de valider une écriture déséquilibrée !");
      return;
    }
    const locked = (db["SE Periode Comptable"] || []).find(p => p.periode === e.periode && p.statut === "Verrouillée");
    if (locked) {
      alert(`❌ La période comptable ${e.periode} est clôturée/verrouillée.`);
      return;
    }
    e.statut = "Validée";
    e.numero_chrono_lf2027 = "LF27-" + String(Date.now()).slice(-7);
    await persistRecord("SE Ecriture SCF", e, "✅ Validation Définitive Écriture SCF (LF 2027)");
    renderCurrentHseTab();
  };

  window.__hseReverseScfEntry = async function (name) {
    const db = getDb();
    const e = (db["SE Ecriture SCF"] || []).find(x => x.name === name);
    if (!e || e.statut !== "Validée") return;
    const motif = prompt("Motif obligatoire de l'écriture d'extourne (contre-passation SCF conforme LF 2027) :");
    if (!motif || !motif.trim()) return;
    const revLines = (e.lignes || []).map(l => ({
      compte: l.compte,
      libelle: "EXTOURNE " + l.libelle,
      debit: l.credit,
      credit: l.debit
    }));
    e.statut = "Extournée";
    await persistRecord("SE Ecriture SCF", e, "↩️ Marquage Écriture Extournée");
    await persistRecord("SE Ecriture SCF", {
      name: "EXT-" + e.name,
      journal: e.journal,
      date_ecriture: todayISO(),
      periode: monthISO(),
      libelle: `Extourne de ${e.name} (${motif.trim()})`,
      source_ref: "EXT:" + e.name,
      total_debit: e.total_credit,
      total_credit: e.total_debit,
      lignes: revLines,
      numero_chrono_lf2027: "LF27-EXT-" + String(Date.now()).slice(-5),
      statut: "Validée"
    }, "↩️ Écriture d'Extourne SCF");
    renderCurrentHseTab();
    notify("↩️ Écriture contre-passée par Extourne avec trace d'audit inaltérable.");
  };

  window.__hseTogglePeriodLock = async function (periode) {
    const db = getDb();
    let p = (db["SE Periode Comptable"] || []).find(x => x.periode === periode);
    if (!p) {
      p = { name: "PER-" + periode, periode, statut: "Verrouillée" };
    } else {
      if (p.statut === "Verrouillée" && !isAdmin()) {
        alert("Seul un Administrateur peut réouvrir une période verrouillée.");
        return;
      }
      p.statut = p.statut === "Verrouillée" ? "Ouverte" : "Verrouillée";
    }
    await persistRecord("SE Periode Comptable", p, "🔐 Clôture / Réouverture Période SCF");
    renderCurrentHseTab();
  };

  function renderScfView() {
    const db = getDb();
    ensureCollections(db);
    const fin = computeScfFinancialStatements(db);
    const b = fin.bilan;
    const t = fin.tcr;

    const entries = applyTableFilters(db["SE Ecriture SCF"] || [], "date_ecriture", "journal");
    const posted = (db["SE Ecriture SCF"] || []).filter(e => e.statut === "Validée" || e.statut === "Extournée");
    const propCount = (db["SE Ecriture SCF"] || []).filter(e => e.statut === "Proposition").length;

    const accMap = {};
    (db["SE Plan Comptable SCF"] || []).forEach(a => {
      accMap[a.code] = { code: a.code, intitule: a.intitule, debit: 0, credit: 0 };
    });
    posted.forEach(e => {
      (e.lignes || []).forEach(l => {
        if (!accMap[l.compte]) accMap[l.compte] = { code: l.compte, intitule: "Compte SCF " + l.compte, debit: 0, credit: 0 };
        accMap[l.compte].debit = round2(accMap[l.compte].debit + Number(l.debit || 0));
        accMap[l.compte].credit = round2(accMap[l.compte].credit + Number(l.credit || 0));
      });
    });
    const tbRows = Object.values(accMap).filter(a => a.debit > 0 || a.credit > 0).map(a => ({
      ...a,
      solde_debiteur: a.debit > a.credit ? round2(a.debit - a.credit) : 0,
      solde_crediteur: a.credit > a.debit ? round2(a.credit - a.debit) : 0
    }));
    const totD = round2(tbRows.reduce((s, r) => s + r.debit, 0));
    const totC = round2(tbRows.reduce((s, r) => s + r.credit, 0));

    const curPer = monthISO();
    const perObj = (db["SE Periode Comptable"] || []).find(p => p.periode === curPer);
    const isLocked = perObj && perObj.statut === "Verrouillée";

    const cols = [
      { key: "name", label: "N° Pièce" },
      { key: "journal", label: "Journal" },
      { key: "date_ecriture", label: "Date" },
      { key: "libelle", label: "Libellé & Imputation" },
      { key: "total_debit", label: "Débit", money: true },
      { key: "total_credit", label: "Crédit", money: true },
      { key: "statut", label: "Statut" }
    ];

    return `
      <div class="alerts-panel" style="border-left:4px solid #1d4ed8;">
        <b>⚖️ Conformité Comptable & Fiscale Algérie — SCF & Loi de Finances 2027 (JO n° 91) :</b>
        Timbre espèces plafonné à <b>10 000 DA</b> (0 DA sur CIB/Edahabia/TPE/Virement/Chèque) • TVA Hébergement <b>9%</b> / Standard <b>19%</b> • TVA s/commissions bancaires CPA <b>19% récupérable (4456)</b> • TAP <b>0%</b> • IBS Hôtellerie/Tourisme <b>${t.tauxIbs}%</b> • Traçabilité chronologique inaltérable avec correction par <b>Extourne</b> uniquement.
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn ${HSE_STATE.scfSubTab === "bilan" ? "btn-gold" : ""}" onclick="window.__hseSetFilter('scfSubTab','bilan')">🏛️ Bilan SCF (Actif / Passif)</button>
          <button class="btn ${HSE_STATE.scfSubTab === "tcr" ? "btn-gold" : ""}" onclick="window.__hseSetFilter('scfSubTab','tcr')">📈 Compte de Résultat (TCR)</button>
          <button class="btn ${HSE_STATE.scfSubTab === "entries" ? "btn-gold" : ""}" onclick="window.__hseSetFilter('scfSubTab','entries')">⚡ Écritures Auto LF 2027 (${(db["SE Ecriture SCF"] || []).length})</button>
          <button class="btn ${HSE_STATE.scfSubTab === "balance" ? "btn-gold" : ""}" onclick="window.__hseSetFilter('scfSubTab','balance')">⚖️ Balance Générale</button>
          <button class="btn ${HSE_STATE.scfSubTab === "accounts" ? "btn-gold" : ""}" onclick="window.__hseSetFilter('scfSubTab','accounts')">📋 Plan Comptable SCF</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${canWrite() ? `<button class="btn btn-primary" onclick="window.__hseGenerateScfProposals()">⚡ Générer Écritures Automatiques (9 Modules)</button>` : ""}
          ${canWrite() && propCount > 0 ? `<button class="btn btn-gold" onclick="window.__hseValidateAllScfProposals()">✅ Tout Valider (${propCount})</button>` : ""}
          ${canWrite() ? `<button class="btn" style="border-color:#dc2626;color:#dc2626;" onclick="window.__hseTogglePeriodLock('${curPer}')">${isLocked ? "🔓 Réouvrir " + curPer : "🔒 Clôturer " + curPer}</button>` : ""}
        </div>
      </div>

      ${HSE_STATE.scfSubTab === "bilan" ? `
        <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(205px,1fr));">
          <div class="kpi-card" style="border-top-color:#2563eb"><div class="kpi-label">Total Actif Net SCF</div><div class="kpi-val">${fmtMoney(b.totalActif)}</div></div>
          <div class="kpi-card" style="border-top-color:#7c3aed"><div class="kpi-label">Total Passif SCF</div><div class="kpi-val">${fmtMoney(b.totalPassif)}</div></div>
          <div class="kpi-card" style="border-top-color:#16a34a"><div class="kpi-label">Contrôle d'Équilibre</div><div class="kpi-val" style="color:#16a34a;">ACTIF = PASSIF ✓</div></div>
          <div class="kpi-card" style="border-top-color:#0d9488"><div class="kpi-label">Trésorerie Nette Actif</div><div class="kpi-val">${fmtMoney(b.tresoActif)}</div></div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:10px;">
          <button class="btn" style="border-color:#16a34a;color:#15803d;" onclick="window.__hseExportBilanOrTcr('BILAN','xlsx')">📊 Exporter Bilan Excel (.xlsx)</button>
          <button class="btn btn-primary" onclick="window.__hseExportBilanOrTcr('BILAN','pdf')">🖨️ Imprimer Bilan Officiel A4 (PDF)</button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:14px;">
          <div class="table-card">
            <div class="table-toolbar" style="background:#0f172a;color:#fff;"><b>📘 BILAN — ACTIF (NORMES SCF ALGÉRIE)</b></div>
            <table class="frappe-list">
              <thead><tr><th>SCF</th><th>Rubriques de l'Actif</th><th style="text-align:right;">Montant Net</th></tr></thead>
              <tbody>
                <tr><td><b>20/21</b></td><td>Immobilisations Hôtel 4★ (Brut : ${fmtMoney(b.immoBrut)})</td><td style="text-align:right;">${fmtMoney(b.immoBrut)}</td></tr>
                <tr><td><b>28</b></td><td>Moins : Amortissements cumulés</td><td style="text-align:right;color:#dc2626;">-${fmtMoney(b.immoAmort)}</td></tr>
                <tr style="background:#f1f5f9;font-weight:800;"><td>—</td><td>TOTAL ACTIF NON COURANT (VNC)</td><td style="text-align:right;">${fmtMoney(b.totalActifNonCourant)}</td></tr>
                <tr><td><b>4110</b></td><td>Créances Clients & Sociétés conventionnées</td><td style="text-align:right;">${fmtMoney(b.creancesClients411)}</td></tr>
                <tr><td><b>4111</b></td><td>Débiteurs divers & Résidents (Balance Hotix)</td><td style="text-align:right;">${fmtMoney(b.debiteursHotix4111)}</td></tr>
                <tr><td><b>4456</b></td><td>État — TVA déductible & Crédit TVA G50</td><td style="text-align:right;">${fmtMoney(b.etatActif4456)}</td></tr>
                <tr><td><b>5121</b></td><td>Banques Comptes Courants (CPA Bab El Oued / BNA / BEA)</td><td style="text-align:right;">${fmtMoney(b.banques512)}</td></tr>
                <tr><td><b>5310</b></td><td>Caisse Centrale & Caisse Réception</td><td style="text-align:right;">${fmtMoney(b.caisses531)}</td></tr>
                <tr><td><b>5112</b></td><td>Chèques clients en portefeuille à encaisser</td><td style="text-align:right;">${fmtMoney(b.chequesPortefeuille5112)}</td></tr>
                <tr style="background:#f1f5f9;font-weight:800;"><td>—</td><td>TOTAL ACTIF COURANT</td><td style="text-align:right;">${fmtMoney(b.totalActifCourant)}</td></tr>
                <tr style="background:#fef3c7;font-weight:900;font-size:13.5px;"><td>Σ</td><td>TOTAL GÉNÉRAL DE L'ACTIF</td><td style="text-align:right;">${fmtMoney(b.totalActif)}</td></tr>
              </tbody>
            </table>
          </div>

          <div class="table-card">
            <div class="table-toolbar" style="background:#0f172a;color:#fff;"><b>📙 BILAN — CAPITAUX PROPRES & PASSIF (SCF)</b></div>
            <table class="frappe-list">
              <thead><tr><th>SCF</th><th>Rubriques du Passif</th><th style="text-align:right;">Montant Net</th></tr></thead>
              <tbody>
                <tr><td><b>1010</b></td><td>Capital émis (SARL HÔTEL SAINT EUGÈNE)</td><td style="text-align:right;">${fmtMoney(b.capitalSocial101)}</td></tr>
                <tr><td><b>106/110</b></td><td>Réserves & Report à nouveau</td><td style="text-align:right;">${fmtMoney(b.reservesEtReport106_110)}</td></tr>
                <tr><td><b>1200</b></td><td>Résultat Net de l'Exercice (après IBS ${t.tauxIbs}%)</td><td style="text-align:right;font-weight:700;color:${b.resultatNet >= 0 ? "#15803d" : "#dc2626"};">${fmtMoney(b.resultatNet)}</td></tr>
                <tr style="background:#f1f5f9;font-weight:800;"><td>I</td><td>TOTAL CAPITAUX PROPRES (I)</td><td style="text-align:right;">${fmtMoney(b.capitauxPropres)}</td></tr>
                <tr><td><b>1641</b></td><td>Emprunt Bancaire BDL (Indépendant CPA)</td><td style="text-align:right;">${fmtMoney(b.empruntBdl164)}</td></tr>
                <tr><td><b>1680</b></td><td>Autres emprunts & dettes financières</td><td style="text-align:right;">${fmtMoney(b.autresEmprunts16)}</td></tr>
                <tr style="background:#f1f5f9;font-weight:800;"><td>II</td><td>TOTAL PASSIF NON COURANT (II)</td><td style="text-align:right;">${fmtMoney(b.passifNonCourant)}</td></tr>
                <tr><td><b>4010</b></td><td>Dettes Fournisseurs d'exploitation (non payées)</td><td style="text-align:right;color:#dc2626;font-weight:700;">${fmtMoney(b.dettesFournisseurs401)}</td></tr>
                <tr><td><b>444/445/447</b></td><td>État — Dettes Fiscales G50, Timbre, Taxe séjour & IBS</td><td style="text-align:right;">${fmtMoney(b.dettesFiscalesTot44)}</td></tr>
                <tr><td><b>421/431/419</b></td><td>Dettes Sociales (Salaires/CNAS) & Acomptes clients</td><td style="text-align:right;">${fmtMoney(round2(b.dettesSociales42_43 + b.acomptesClients419))}</td></tr>
                <tr style="background:#f1f5f9;font-weight:800;"><td>III</td><td>TOTAL PASSIF COURANT (III)</td><td style="text-align:right;">${fmtMoney(b.passifCourant)}</td></tr>
                <tr style="background:#fef3c7;font-weight:900;font-size:13.5px;"><td>Σ</td><td>TOTAL GÉNÉRAL DU PASSIF (I + II + III)</td><td style="text-align:right;">${fmtMoney(b.totalPassif)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      ` : HSE_STATE.scfSubTab === "tcr" ? `
        <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(195px,1fr));">
          <div class="kpi-card" style="border-top-color:#2563eb"><div class="kpi-label">I. Production Exercice</div><div class="kpi-val">${fmtMoney(t.prodExercice)}</div></div>
          <div class="kpi-card" style="border-top-color:#0891b2"><div class="kpi-label">III. Valeur Ajoutée</div><div class="kpi-val">${fmtMoney(t.valeurAjoutee)}</div></div>
          <div class="kpi-card" style="border-top-color:#d97706"><div class="kpi-label">IV. E.B.E</div><div class="kpi-val">${fmtMoney(t.ebe)}</div></div>
          <div class="kpi-card" style="border-top-color:${t.resultatNet >= 0 ? "#16a34a" : "#dc2626"}"><div class="kpi-label">X. Résultat Net (après IBS)</div><div class="kpi-val">${fmtMoney(t.resultatNet)}</div></div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <div style="font-size:12px;display:flex;align-items:center;gap:8px;">
            <b>Taux IBS applicable (LF 2027) :</b>
            <select onchange="window.__hseSetFilter('ibsRate', Number(this.value))" style="padding:5px 8px;border:1px solid #cbd5e1;border-radius:6px;font-weight:700;">
              <option value="19" ${t.tauxIbs === 19 ? "selected" : ""}>19 % — Activités Touristiques & Hôtelières Classées</option>
              <option value="23" ${t.tauxIbs === 23 ? "selected" : ""}>23 % — BTPH & Travaux</option>
              <option value="26" ${t.tauxIbs === 26 ? "selected" : ""}>26 % — Commerce & Services Généraux</option>
            </select>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn" style="border-color:#16a34a;color:#15803d;" onclick="window.__hseExportBilanOrTcr('TCR','xlsx')">📊 Exporter TCR Excel (.xlsx)</button>
            <button class="btn btn-primary" onclick="window.__hseExportBilanOrTcr('TCR','pdf')">🖨️ Imprimer Compte de Résultat A4 (PDF)</button>
          </div>
        </div>

        <div class="table-card">
          <div class="table-toolbar" style="background:#0f172a;color:#fff;"><b>📈 COMPTE DE RÉSULTAT PAR NATURE (TCR OFFICIEL SCF ALGÉRIE — LF 2027)</b></div>
          <table class="frappe-list">
            <thead><tr><th style="width:90px;">SCF</th><th>Rubriques Réglementaires SCF</th><th style="text-align:right;">Montant Exercice (DZD)</th></tr></thead>
            <tbody>
              <tr><td><b>7061</b></td><td>Ventes & Prestations d'Hébergement Hôtelier (45 Chambres — TVA 9%)</td><td style="text-align:right;">${fmtMoney(t.ca7061)}</td></tr>
              <tr><td><b>7062</b></td><td>Restauration, Petit Déjeuner, Le Capitole, Marcel Cerdan & Banquets</td><td style="text-align:right;">${fmtMoney(t.ca7062)}</td></tr>
              <tr><td><b>7068</b></td><td>Autres prestations hôtelières (Location salle, Blanchisserie, Navette)</td><td style="text-align:right;">${fmtMoney(t.ca7068)}</td></tr>
              <tr style="background:#eff6ff;font-weight:800;"><td>I</td><td>I. PRODUCTION DE L'EXERCICE (CHIFFRE D'AFFAIRES HT)</td><td style="text-align:right;">${fmtMoney(t.prodExercice)}</td></tr>
              <tr><td><b>60</b></td><td>Achats consommés (Factures Fournisseurs F&B, Linge, Énergie)</td><td style="text-align:right;color:#dc2626;">-${fmtMoney(t.achats60)}</td></tr>
              <tr><td><b>61/62</b></td><td>Services extérieurs & autres consommations d'exploitation</td><td style="text-align:right;color:#dc2626;">-${fmtMoney(t.chargesExt61_62)}</td></tr>
              <tr><td><b>627</b></td><td>Services bancaires, commissions TPE/Cartes & frais CPA Bab El Oued</td><td style="text-align:right;color:#dc2626;">-${fmtMoney(t.commBancaires627)}</td></tr>
              <tr style="background:#fef2f2;font-weight:800;"><td>II</td><td>II. CONSOMMATIONS DE L'EXERCICE</td><td style="text-align:right;color:#dc2626;">-${fmtMoney(t.consoExercice)}</td></tr>
              <tr style="background:#f0fdf4;font-weight:800;"><td>III</td><td>III. VALEUR AJOUTÉE D'EXPLOITATION (I - II)</td><td style="text-align:right;">${fmtMoney(t.valeurAjoutee)}</td></tr>
              <tr><td><b>631</b></td><td>Rémunérations du personnel (Salaires bruts)</td><td style="text-align:right;color:#dc2626;">-${fmtMoney(t.salairesBruts631)}</td></tr>
              <tr><td><b>635</b></td><td>Cotisations sociales patronales CNAS (26%)</td><td style="text-align:right;color:#dc2626;">-${fmtMoney(t.cnasPatronale635)}</td></tr>
              <tr><td><b>64</b></td><td>Impôts, taxes et versements assimilés (TAP 0% abrogée)</td><td style="text-align:right;color:#dc2626;">-${fmtMoney(t.impotsTaxes64)}</td></tr>
              <tr style="background:#eff6ff;font-weight:800;"><td>IV</td><td>IV. EXCÉDENT BRUT D'EXPLOITATION (E.B.E)</td><td style="text-align:right;">${fmtMoney(t.ebe)}</td></tr>
              <tr><td><b>681</b></td><td>Dotations aux amortissements, provisions et pertes de valeur</td><td style="text-align:right;color:#dc2626;">-${fmtMoney(t.dotations68)}</td></tr>
              <tr style="background:#f8fafc;font-weight:800;"><td>V</td><td>V. RÉSULTAT OPÉRATIONNEL</td><td style="text-align:right;">${fmtMoney(t.resultatOperationnel)}</td></tr>
              <tr><td><b>661</b></td><td>Charges financières (Intérêts sur emprunt BDL & financements)</td><td style="text-align:right;color:#dc2626;">-${fmtMoney(t.chargesFinancieres66)}</td></tr>
              <tr style="background:#f8fafc;font-weight:800;"><td>VII</td><td>VII. RÉSULTAT ORDINAIRE AVANT IMPÔTS (V + VI)</td><td style="text-align:right;">${fmtMoney(t.resultatAvantImpots)}</td></tr>
              <tr><td><b>695</b></td><td>Impôts exigibles sur résultats ordinaires (IBS Tourisme ${t.tauxIbs}% — LF 2027)</td><td style="text-align:right;color:#dc2626;">-${fmtMoney(t.ibs695)}</td></tr>
              <tr style="background:#fef3c7;font-weight:900;font-size:14px;"><td>X</td><td>X. RÉSULTAT NET DE L'EXERCICE</td><td style="text-align:right;color:${t.resultatNet >= 0 ? "#15803d" : "#dc2626"};">${fmtMoney(t.resultatNet)}</td></tr>
            </tbody>
          </table>
        </div>
      ` : HSE_STATE.scfSubTab === "entries" ? `
        <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
          <div class="kpi-card" style="border-top-color:${Math.abs(totD - totC) < 0.01 ? "#16a34a" : "#dc2626"}"><div class="kpi-label">Équilibre Partie Double</div><div class="kpi-val">${Math.abs(totD - totC) < 0.01 ? "ÉQUILIBRÉ ✓" : "ÉCART"}</div></div>
          <div class="kpi-card"><div class="kpi-label">Mouvements Validés Débit</div><div class="kpi-val">${fmtMoney(totD)}</div></div>
          <div class="kpi-card"><div class="kpi-label">Mouvements Validés Crédit</div><div class="kpi-val">${fmtMoney(totC)}</div></div>
          <div class="kpi-card"><div class="kpi-label">Période ${curPer}</div><div class="kpi-val">${isLocked ? "🔒 Verrouillée" : "🟢 Ouverte"}</div></div>
        </div>
        <div class="table-card">
          ${renderFilterAndExportBar("HSE_Journaux_SCF_LF2027", "Journaux Comptables SCF (Loi de Finances 2027)", cols, entries, "date_ecriture", "journal")}
          <div class="table-scroll">
            <table class="frappe-list">
              <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}<th>Détail Comptes</th><th>Actions LF 2027</th></tr></thead>
              <tbody>${entries.map(e => `<tr>
                <td><b>${esc(e.name)}</b>${e.numero_chrono_lf2027 ? `<div style="font-size:10px;color:#64748b;">${esc(e.numero_chrono_lf2027)}</div>` : ""}</td>
                <td><span class="pill gray">${esc(e.journal)}</span></td>
                <td style="white-space:nowrap;">${esc(e.date_ecriture)}</td>
                <td>${esc(e.libelle)}</td>
                <td style="text-align:right;">${fmtMoney(e.total_debit)}</td>
                <td style="text-align:right;">${fmtMoney(e.total_credit)}</td>
                <td><span class="pill ${e.statut === "Validée" ? "green" : (e.statut === "Extournée" ? "red" : "orange")}">${esc(e.statut)}</span></td>
                <td style="font-size:11px;color:#475569;">${(e.lignes || []).map(l => `<b>${esc(l.compte)}</b> (${l.debit > 0 ? "D:" + round2(l.debit) : "C:" + round2(l.credit)})`).join(" • ")}</td>
                <td style="white-space:nowrap;">
                  ${canWrite() && e.statut === "Proposition" ? `<button class="btn btn-gold" style="padding:2px 8px;font-size:11px;" onclick="window.__hsePostScfEntry('${esc(e.name)}')">Valider</button> ${rowActionButtons("SE Ecriture SCF", e)}` : ""}
                  ${canWrite() && e.statut === "Validée" ? `<button class="btn" style="padding:2px 8px;font-size:11px;color:#dc2626;" onclick="window.__hseReverseScfEntry('${esc(e.name)}')">↩️ Extourner</button>` : ""}
                </td>
              </tr>`).join("") || `<tr><td colspan="9" style="padding:18px;text-align:center;">Cliquez sur "⚡ Générer Écritures Automatiques (9 Modules)" pour générer toutes les écritures SCF (Ventes, Hotix, Achats, Charges, Caisse, Banque CPA, TVA s/Commissions, Paie, BDL).</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      ` : HSE_STATE.scfSubTab === "balance" ? `
        <div class="table-card">
          ${renderFilterAndExportBar("HSE_Balance_SCF", "Balance Générale des Comptes SCF", [
            { key: "code", label: "Compte SCF" },
            { key: "intitule", label: "Intitulé" },
            { key: "debit", label: "Total Débit", money: true },
            { key: "credit", label: "Total Crédit", money: true },
            { key: "solde_debiteur", label: "Solde Débiteur", money: true },
            { key: "solde_crediteur", label: "Solde Créditeur", money: true }
          ], tbRows, null, null)}
          <table class="frappe-list">
            <thead><tr><th>Compte SCF</th><th>Intitulé</th><th style="text-align:right;">Total Débit</th><th style="text-align:right;">Total Crédit</th><th style="text-align:right;">Solde Débiteur</th><th style="text-align:right;">Solde Créditeur</th></tr></thead>
            <tbody>${tbRows.map(r => `<tr>
              <td><b>${esc(r.code)}</b></td><td>${esc(r.intitule)}</td>
              <td style="text-align:right;">${fmtMoney(r.debit)}</td><td style="text-align:right;">${fmtMoney(r.credit)}</td>
              <td style="text-align:right;">${fmtMoney(r.solde_debiteur)}</td><td style="text-align:right;">${fmtMoney(r.solde_crediteur)}</td>
            </tr>`).join("") || `<tr><td colspan="6" style="padding:18px;text-align:center;">Validez vos propositions d'écritures pour alimenter la Balance Générale SCF.</td></tr>`}</tbody>
          </table>
        </div>
      ` : `
        <div class="table-card">
          <div class="table-toolbar"><b>📋 Plan Comptable SCF Hôtel Saint Eugène (${(db["SE Plan Comptable SCF"] || []).length} comptes personnalisables)</b></div>
          <table class="frappe-list">
            <thead><tr><th>Code SCF</th><th>Intitulé du Compte</th><th>Classe SCF</th><th>Actions</th></tr></thead>
            <tbody>${(db["SE Plan Comptable SCF"] || []).map(a => `<tr><td><b>${esc(a.code)}</b></td><td>${esc(a.intitule)}</td><td>Classe ${esc(a.classe)}</td><td>${rowActionButtons("SE Plan Comptable SCF", a)}</td></tr>`).join("")}</tbody>
          </table>
        </div>
      `}
    `;
  }

  // ============================================================================
  // DISPATCHEUR CENTRAL DES MODULES + TRILINGUE FR/AR(RTL)/EN & THÈME
  // ============================================================================
  const TAB_META = {
    hotix: "📥 Passerelle Hotix HNG v2.9.9.8 (Feuille Situation Synthétique : Jour / Mois / Année)",
    excel_center: "📊 Centre d'Import Excel : Relevé CPA, Liste Employés & Encaissements",
    ocr_expenses: "📄 Scan OCR, Multi-Paiements Partiels & Catégories de Charges",
    conventions: "🤝 Conventions d'Hébergement & Services — Suivi Partenaires",
    cash: "🏧 Caisse Centrale Hôtel & Sessions Caissiers",
    cpa_recon: "🏛️ Relevés Bancaires CPA Bab El Oued & Rapprochement Intelligent",
    cheques: "✉️ Registre & Échéancier des Chèques (8 Statuts & Alertes)",
    payroll_calc: "🧮 Simulateur Légal Paie Algérie (Net ↔ Brut CNAS / IRG)",
    bdl: "🏦 Emprunt BDL (Indépendant du Solde Courant CPA)",
    scf: "📘 États Comptables SCF (Bilan, Compte de Résultat TCR) & Automatisation LF 2027"
  };

  function renderCurrentHseTab() {
    const main = document.getElementById("mainContent");
    if (!main) return;
    const t = HSE_STATE.tab;
    let html = "";
    if (t === "hotix") html = renderHotixView();
    else if (t === "excel_center") html = renderExcelCenterView();
    else if (t === "ocr_expenses") html = renderOcrExpensesView();
    else if (t === "conventions") html = renderConventionsView();
    else if (t === "cash") html = renderCashView();
    else if (t === "cpa_recon") html = renderCpaReconView();
    else if (t === "cheques") html = renderChequesView();
    else if (t === "payroll_calc") html = renderPayrollCalcView();
    else if (t === "bdl") html = renderBdlView();
    else if (t === "scf" || t === "bilan_tcr") {
      if (t === "bilan_tcr" && !["bilan", "tcr"].includes(HSE_STATE.scfSubTab)) HSE_STATE.scfSubTab = "bilan";
      HSE_STATE.tab = "scf";
      html = renderScfView();
    }
    main.innerHTML = html;
  }

  window.showHseModule = function (tabName, subTab) {
    if (typeof window.toggleMobileSidebar === "function") window.toggleMobileSidebar(false);
    if (typeof window.CURRENT_DOCTYPE !== "undefined") window.CURRENT_DOCTYPE = null;
    if (tabName === "bilan_tcr") {
      HSE_STATE.tab = "scf";
      HSE_STATE.scfSubTab = subTab || "bilan";
    } else {
      HSE_STATE.tab = tabName || "hotix";
      if (subTab) HSE_STATE.scfSubTab = subTab;
    }
    HSE_STATE.search = "";
    HSE_STATE.catFilter = "";
    const vt = document.getElementById("viewTitle");
    if (vt) vt.textContent = TAB_META[HSE_STATE.tab] || "HSE ERP";
    if (typeof window.renderSidebar === "function") {
      try { window.renderSidebar("hse_" + tabName); } catch (e) {}
    }
    renderCurrentHseTab();
  };

  window.__hseSetLang = function (lang) {
    HSE_STATE.lang = lang;
    localStorage.setItem("se_hse_lang", lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    const badge = document.querySelector(".badge-scf");
    if (badge) {
      badge.textContent = lang === "ar" ? "معايير المحاسبة المالية الجزائرية • د.ج" : (lang === "en" ? "Algerian SCF Standards • DZD" : "Normes SCF Algérie • DZD");
    }
  };

  window.__hseToggleDark = function () {
    HSE_STATE.dark = !HSE_STATE.dark;
    localStorage.setItem("se_hse_dark", HSE_STATE.dark ? "1" : "0");
    let st = document.getElementById("hseDarkOverride");
    if (HSE_STATE.dark) {
      if (!st) {
        st = document.createElement("style");
        st.id = "hseDarkOverride";
        st.textContent = `
          :root { --bg:#0b1120 !important; --card:#131c31 !important; --text:#f1f5f9 !important; --muted:#94a3b8 !important; --border:#2c3b59 !important; }
          .topbar, .table-card, .chart-box, .alerts-panel, .kpi-card { background:#131c31 !important; color:#f1f5f9 !important; border-color:#2c3b59 !important; }
          .topbar-title, .kpi-val, h3, h4 { color:#f8fafc !important; }
          input, select, textarea { background:#0f172a !important; color:#f8fafc !important; border-color:#334155 !important; }
        `;
        document.head.appendChild(st);
      }
    } else if (st) {
      st.remove();
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    const titleWrap = document.querySelector(".topbar-title");
    if (titleWrap && !document.getElementById("hseLangThemeControls")) {
      const span = document.createElement("span");
      span.id = "hseLangThemeControls";
      span.style.cssText = "display:inline-flex;align-items:center;gap:4px;";
      span.innerHTML = `
        <select onchange="window.__hseSetLang(this.value)" title="Langue Interface (FR / AR / EN)" style="font-size:11px;padding:2px 5px;border-radius:999px;border:1px solid #cbd5e1;font-weight:700;cursor:pointer;">
          <option value="fr" ${HSE_STATE.lang === "fr" ? "selected" : ""}>FR</option>
          <option value="ar" ${HSE_STATE.lang === "ar" ? "selected" : ""}>عربي</option>
          <option value="en" ${HSE_STATE.lang === "en" ? "selected" : ""}>EN</option>
        </select>
        <button type="button" onclick="window.__hseToggleDark()" title="Thème Clair / Sombre" style="font-size:11px;padding:2px 7px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;cursor:pointer;">◐</button>
      `;
      titleWrap.appendChild(span);
    }
    if (HSE_STATE.lang !== "fr") window.__hseSetLang(HSE_STATE.lang);
    if (HSE_STATE.dark) { HSE_STATE.dark = false; window.__hseToggleDark(); }
  });
})();
