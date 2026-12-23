# Ingredient exclusions — import allergen aliases
import json, urllib.request
url = 'https://raw.githubusercontent.com/openfoodfacts/openfoodfacts-server/main/taxonomies/allergens.txt'

# Map source names to app categories
groups = {
    'milk': 'dairy',
    'eggs': 'eggs',
    'fish': 'fish',
    'peanuts': 'peanuts',
    'soybeans': 'soy',
    'nuts': 'tree nuts',
    'celery': 'celery',
    'sesame seeds': 'sesame',
    'sulphur dioxide and sulphites': 'sulphites',
    'lupin': 'lupin',
    'crustaceans': 'shellfish',
    'molluscs': 'shellfish'
}
out = {}

# Collect English names and omit ambiguous terms
for line in urllib.request.urlopen(url, timeout=30).read().decode().splitlines():
    if not line.startswith('en: '):
        continue
    terms = [t.strip().lower() for t in line[4:].split(',')]
    if terms[0] in groups:
        out.setdefault(groups[terms[0]], []).extend((t for t in terms if t not in [
            'nuts',
            'sole',
            'other nuts',
            'other tree nuts'
        ]))

# Save lookup data
json.dump(out, open('data/aliases.json', 'w'), ensure_ascii=False, indent=2)
