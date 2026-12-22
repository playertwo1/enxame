set -e
cat > 'retorno.md' <<'FIXTURE_EOF'
STATUS: PASS
Arquivos: exportador.py, test_exportador.py
Testes: 8/8
FIXTURE_EOF
printf '# Etapas\n\n- [ ] Exportador\n' > ETAPAS.md
