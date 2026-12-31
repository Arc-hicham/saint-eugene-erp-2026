# -*- coding: utf-8 -*-
"""
Backward-compatible launcher entry point for HSE ERP (Hôtel Saint Eugène).
All business logic, SQLite migrations, security, RBAC, and modular views now live in:
  - application/
  - backend/
  - modules/
  - integrations/
  - services/
  - security/
  - database/ & migrations/
  - frontend/ & components/
"""
from __future__ import annotations

from application.main import main

if __name__ == "__main__":
    raise SystemExit(main())
