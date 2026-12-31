-- =============================================================================
-- HSE ERP — Migration 002: Algerian SCF Chart of Accounts, Expense Categories,
-- Payment Methods, Official Hotel Settings, CPA/BDL Accounts & Legal Payroll
-- =============================================================================

INSERT OR IGNORE INTO hotel_settings (id) VALUES (1);

-- Payment Methods
INSERT OR IGNORE INTO payment_methods_config (code, name_fr, name_ar, name_en, scf_account, is_active) VALUES
('CASH',          'Espèces',           'نقداً',             'Cash',          '531000', 1),
('CHEQUE',        'Chèque',            'شيك بنكي',         'Cheque',        '511200', 1),
('BANK_TRANSFER', 'Virement bancaire', 'تحويل بنكي',       'Bank transfer', '512100', 1),
('CIB_CARD',      'Carte CIB / TPE',   'بطاقة بنكية CIB',  'CIB / Card',    '512100', 1),
('OTHER',         'Autre moyen',       'وسيلة أخرى',       'Other method',  '512100', 1);

-- 15 Required Configurable Hotel Expense Categories
INSERT OR IGNORE INTO expense_categories (code, name_fr, name_ar, name_en, scf_account, is_active, is_system) VALUES
('FOOD_BEVERAGE',    'Alimentation et boissons',       'الأغذية والمشروبات',        'Food and beverages',     '601100', 1, 1),
('CLEANING',         'Nettoyage et hygiène',           'التنظيف والنظافة',          'Cleaning',               '602200', 1, 1),
('ACCOM_SUPPLIES',   'Fournitures d''hébergement',     'مستلزمات الإيواء والغرف',   'Accommodation supplies', '602300', 1, 1),
('REST_SUPPLIES',    'Fournitures de restauration',    'مستلزمات المطعم',           'Restaurant supplies',    '602400', 1, 1),
('MAINTENANCE',      'Maintenance et réparations',     'الصيانة والإصلاحات',        'Maintenance',            '615000', 1, 1),
('ELECTRICITY',      'Électricité',                    'الكهرباء',                  'Electricity',            '607100', 1, 1),
('GAS',              'Gaz',                            'الغاز',                     'Gas',                    '607200', 1, 1),
('WATER',            'Eau',                            'المياه',                    'Water',                  '607300', 1, 1),
('OFFICE_SUPPLIES',  'Fournitures de bureau',          'لوازم المكتب',              'Office supplies',        '602500', 1, 1),
('SALARIES',         'Salaires et rémunérations',      'الأجور والرواتب',           'Salaries',               '631000', 1, 1),
('SOCIAL_CONTRIB',   'Cotisations sociales (CNAS)',    'الاشتراكات الاجتماعية',     'Social contributions',   '635000', 1, 1),
('TAXES',            'Impôts et taxes',                'الضرائب والرسوم',           'Taxes',                  '640000', 1, 1),
('BANK_CHARGES',     'Frais et commissions bancaires', 'العمولات والمصاريف البنكية','Bank charges',           '627000', 1, 1),
('LOAN_EXPENSES',    'Charges d''emprunt (Intérêts)',  'مصاريف وفوائد القروض',      'Loan expenses',          '661000', 1, 1),
('OTHER_EXPENSES',   'Autres charges d''exploitation', 'مصاريف استغلال أخرى',       'Other expenses',         '628000', 1, 1);

-- Algerian SCF Chart of Accounts (Core Hotel Accounts, Customizable)
INSERT OR IGNORE INTO scf_accounts (code, label_fr, label_ar, label_en, scf_class, account_type) VALUES
('101000', 'Capital social (SARL Hôtel Saint Eugène)', 'رأس المال الاجتماعي', 'Share Capital', 1, 'EQUITY'),
('120000', 'Résultat de l''exercice', 'نتيجة السنة المالية', 'Net Fiscal Result', 1, 'EQUITY'),
('164100', 'Emprunt bancaire BDL (Long/Moyen Terme)', 'قرض بنكي لدى BDL', 'BDL Bank Loan Principal', 1, 'LIABILITY'),
('213000', 'Constructions & aménagements hôteliers', 'المباني والتهيئات الفندقية', 'Hotel Buildings & Improvements', 2, 'ASSET'),
('218000', 'Équipements hôteliers & informatiques', 'التجهيزات الفندقية والمعلوماتية', 'Hotel & IT Equipment', 2, 'ASSET'),
('401000', 'Fournisseurs d''exploitation', 'موردو الاستغلال', 'Trade Suppliers', 4, 'LIABILITY'),
('411000', 'Clients hôteliers & sociétés conventionnées', 'الزبائن والشركات المتعاقدة', 'Hotel Customers & Corporate Accounts', 4, 'ASSET'),
('419100', 'Clients - Avances et acomptes reçus', 'تسبقات الزبائن المستلمة', 'Customer Advances Received', 4, 'LIABILITY'),
('421000', 'Personnel - Rémunérations dues', 'المستخدمون - الأجور المستحقة', 'Net Salaries Payable', 4, 'LIABILITY'),
('431000', 'CNAS - Cotisations sociales à payer', 'الصندوق الوطني للتأمينات الاجتماعية CNAS', 'CNAS Contributions Payable', 4, 'LIABILITY'),
('442000', 'État - IRG retenu à la source sur salaires', 'الضريبة على الدخل الإجمالي IRG', 'Employee IRG Withholding Payable', 4, 'LIABILITY'),
('445600', 'État - TVA déductible sur achats et charges', 'الرسم على القيمة المضافة القابل للاسترجاع', 'Deductible Input VAT', 4, 'ASSET'),
('445700', 'État - TVA collectée (9% & 19%)', 'الرسم على القيمة المضافة المحصل', 'Collected Output VAT', 4, 'LIABILITY'),
('445800', 'État - TVA à décaisser / Crédit de TVA (G50)', 'الرسم على القيمة المضافة المستحق G50', 'Net VAT Payable (G50)', 4, 'LIABILITY'),
('447100', 'État - Droits de timbre espèces collectés', 'حقوق الطابع الجبائي المحصلة نقداً', 'Cash Stamp Duty Payable', 4, 'LIABILITY'),
('447200', 'Commune - Taxe de séjour hôtelière 4★ (500 DA)', 'رسم الإقامة الفندقي 4 نجوم', 'Tourist Tax Payable', 4, 'LIABILITY'),
('511200', 'Chèques à l''encaissement', 'شيكات قيد التحصيل', 'Cheques Pending Collection', 5, 'ASSET'),
('511500', 'Chèques émis à payer', 'شيكات صادرة للدفع', 'Issued Cheques Clearing', 5, 'LIABILITY'),
('512100', 'Banque CPA Bab El Oued - Compte Courant DZD', 'البنك الشعبي الجزائري CPA - الحساب الجاري', 'CPA Current Bank Account (DZD)', 5, 'ASSET'),
('512900', 'Cartes CIB / TPE à encaisser', 'مستحقات الدفع الإلكتروني CIB/TPE', 'CIB/Card Clearing Account', 5, 'ASSET'),
('531000', 'Caisse Centrale Hôtel Saint Eugène', 'الصندوق المركزي للفندق', 'Central Hotel Cash Register', 5, 'ASSET'),
('581000', 'Virements internes (Caisse ↔ Banque CPA)', 'التحويلات الداخلية بين الصندوق والبنك', 'Internal Cash-Bank Transfers', 5, 'ASSET'),
('601100', 'Achats consommés - Alimentation & Boissons', 'مشتريات الأغذية والمشروبات', 'Food & Beverage Purchases', 6, 'EXPENSE'),
('602200', 'Achats - Produits de nettoyage & hygiène', 'مواد التنظيف والنظافة', 'Cleaning Supplies Expense', 6, 'EXPENSE'),
('602300', 'Achats - Fournitures d''hébergement', 'مستلزمات الإيواء', 'Accommodation Supplies Expense', 6, 'EXPENSE'),
('602400', 'Achats - Fournitures de restauration', 'مستلزمات المطعم', 'Restaurant Supplies Expense', 6, 'EXPENSE'),
('602500', 'Achats - Fournitures de bureau', 'لوازم المكتب', 'Office Supplies Expense', 6, 'EXPENSE'),
('607100', 'Achats non stockés - Électricité', 'استهلاك الكهرباء', 'Electricity Expense', 6, 'EXPENSE'),
('607200', 'Achats non stockés - Gaz', 'استهلاك الغاز', 'Gas Expense', 6, 'EXPENSE'),
('607300', 'Achats non stockés - Eau', 'استهلاك المياه', 'Water Expense', 6, 'EXPENSE'),
('615000', 'Entretien, réparations et maintenance', 'الصيانة والإصلاحات', 'Maintenance & Repairs', 6, 'EXPENSE'),
('627000', 'Services bancaires et commissions', 'الخدمات والعمولات البنكية', 'Bank Commissions & Charges', 6, 'EXPENSE'),
('628000', 'Autres charges externes d''exploitation', 'مصاريف خارجية أخرى', 'Other Operating Expenses', 6, 'EXPENSE'),
('631000', 'Rémunérations du personnel (Salaires bruts)', 'أجور المستخدمين الإجمالية', 'Gross Salaries & Wages', 6, 'EXPENSE'),
('635000', 'Cotisations aux organismes sociaux (CNAS 26%)', 'اشتراكات الضمان الاجتماعي لحصة المستخدم', 'Employer CNAS Contributions (26%)', 6, 'EXPENSE'),
('640000', 'Impôts, taxes et versements assimilés', 'الضرائب والرسوم', 'Operating Taxes & Duties', 6, 'EXPENSE'),
('661000', 'Charges d''intérêts sur emprunt BDL', 'أعباء فوائد قرض BDL', 'BDL Loan Interest Expense', 6, 'EXPENSE'),
('706100', 'Prestations d''hébergement hôtelier (TVA 9%)', 'إيرادات الإيواء الفندقي', 'Accommodation Revenue', 7, 'REVENUE'),
('706200', 'Prestations de restauration & banquets (TVA 19%)', 'إيرادات المطعم والحفلات', 'Restaurant & Banquet Revenue', 7, 'REVENUE'),
('706800', 'Autres prestations et services hôteliers', 'خدمات فندقية أخرى', 'Other Hotel Services Revenue', 7, 'REVENUE');

-- Initial Central Cash Register
INSERT OR IGNORE INTO cash_registers (code, name, scf_account, opening_balance, current_balance, is_active) VALUES
('CAISSE-CENTRALE', 'Caisse Centrale Hôtel Saint Eugène', '531000', 850000.0, 850000.0, 1);

-- Initial Bank Accounts: CPA (Operating Current Account) & BDL (Separate Loan Relationship)
INSERT OR IGNORE INTO bank_accounts (code, bank_name, account_name, account_role, rib, scf_account, opening_balance, current_balance, currency, is_active) VALUES
('CPA-COURANT', 'Crédit Populaire d''Algérie (CPA)', 'CPA Bab El Oued (175) - Compte Courant Hôtel', 'CURRENT_OPERATING', '004 00175 4000261090 62', '512100', 4100000.0, 4100000.0, 'DZD', 1),
('BDL-EMPRUNT', 'Banque de Développement Local (BDL)', 'Relation Crédit BDL (Indépendant du solde CPA)', 'LOAN_RELATIONSHIP', '005 00116 0000000000 00', '164100', 0.0, 0.0, 'DZD', 1);

-- Verified Algerian Payroll Legal Parameters (LF Algérie — CNAS 9%/26% & Progressive IRG Barème)
INSERT OR IGNORE INTO payroll_legal_params (
    code, label, effective_from, effective_to,
    cnas_employee_rate, cnas_employer_rate,
    irg_exemption_threshold, irg_smoothing_upper,
    irg_abatement_rate, irg_abatement_min, irg_abatement_max,
    irg_brackets_json, is_verified, notes
) VALUES (
    'DZ-LF-2022-2026',
    'Barème Légal Algérie (Loi de Finances — CNAS 9%/26% & IRG Salaires)',
    '2022-01-01',
    NULL,
    9.0, 26.0,
    30000.0, 35000.0,
    40.0, 1000.0, 1500.0,
    '[[20000.0, 0.0], [40000.0, 0.23], [80000.0, 0.27], [160000.0, 0.30], [320000.0, 0.33], [999999999.0, 0.35]]',
    1,
    'Exonération totale IRG <= 30 000 DA; décote lissée entre 30 001 et 35 000 DA ((IRG * 137/51) - (27925/8)); abattement 40% borné [1000, 1500] DA.'
);
