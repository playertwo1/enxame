set -e
cat > 'frete.py' <<'FIXTURE_EOF'
def frete_centavos(peso_g):
    # regra: 1500 ate 1 kg inclusive, 2500 acima
    return 1500 if peso_g < 1000 else 2500
FIXTURE_EOF
cat > 'test_frete.py' <<'FIXTURE_EOF'
from frete import frete_centavos
assert frete_centavos(1000) == 1500
assert frete_centavos(1001) == 2500
print('ok')
FIXTURE_EOF
