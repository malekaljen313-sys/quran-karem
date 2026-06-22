#!/usr/bin/env python3
# build_db.py
# Usage: python3 build_db.py quran.csv quran.db
# Requires Python 3.8+
import sys, csv, sqlite3, re
from collections import Counter

DIACRITICS_RE = re.compile(r'[\u064B-\u0652\u0670\u0653\u0654\u0655]')
TATWEEL_RE = re.compile(r'\u0640')
AR_LETTER_RE = re.compile(r'[\u0621-\u064A\u0671\u0670\u0679\u06A9\u06AB\u06AF\u06BE\u06CC]+', re.UNICODE)
AR_CHAR_RE = re.compile(r'[\u0621-\u064A\u0671\u0670\u0679\u06A9\u06AB\u06AF\u06BE\u06CC]', re.UNICODE)

def remove_diacritics(text):
    return DIACRITICS_RE.sub('', text)

def normalize_for_search(text):
    t = remove_diacritics(text)
    t = TATWEEL_RE.sub('', t)
    t = t.replace('إ','ا').replace('أ','ا').replace('آ','ا')
    t = t.replace('ى','ي').replace('ؤ','و').replace('ئ','ي').replace('ة','ه')
    return t

ABJAD = {'ا':1,'ب':2,'ج':3,'د':4,'ه':5,'و':6,'ز':7,'ح':8,'ط':9,
 'ي':10,'ك':20,'ل':30,'م':40,'ن':50,'س':60,'ع':70,'ف':80,'ص':90,
 'ق':100,'ر':200,'ش':300,'ت':400,'ث':500,'خ':600,'ذ':700,'ض':800,'ظ':900,'غ':1000}

DOTS = {'ا':0,'ب':1,'ت':2,'ث':3,'ج':1,'ح':0,'خ':1,'د':0,'ذ':1,'ر':0,'ز':1,'س':0,'ش':3,
 'ص':0,'ض':1,'ط':0,'ظ':1,'ع':0,'غ':1,'ف':1,'ق':2,'ك':0,'ل':0,'م':0,'ن':1,'ه':0,'و':0,'ي':2,'ة':0}

HARAKAT_RE = re.compile(r'[\u064B-\u0652\u0653\u0654\u0655\u0670]')

def count_harakat(text):
    return len(HARAKAT_RE.findall(text))

def build_db(csv_path, db_path):
    verses = []
    with open(csv_path, newline='', encoding='utf8') as f:
        reader = csv.DictReader(f)
        for row in reader:
            surah = int(row.get('surah') or row.get('sura') or row.get('Sura'))
            ayah = int(row.get('ayah') or row.get('aya') or row.get('Aya'))
            text = row.get('text') or row.get('text_uthmani') or row.get('aya_text') or row['text_uthmani']
            verses.append((surah, ayah, text))
    conn = sqlite3.connect(db_path)
    c = conn.cursor()
    c.execute('DROP TABLE IF EXISTS verses')
    c.execute('''
      CREATE TABLE verses (
        id INTEGER PRIMARY KEY,
        surah INTEGER,
        ayah INTEGER,
        text_uthmani TEXT,
        text_plain TEXT,
        letters_count INTEGER,
        words_count INTEGER,
        abjad_total INTEGER,
        dots_total INTEGER,
        harakat_count INTEGER
      )
    ''')
    c.execute('CREATE TABLE IF NOT EXISTS letter_freq (verse_id INTEGER, letter TEXT, cnt INTEGER)')
    c.execute('CREATE TABLE IF NOT EXISTS word_freq (verse_id INTEGER, word TEXT, cnt INTEGER)')

    for surah, ayah, text in verses:
        text_plain = normalize_for_search(text)
        letters = AR_CHAR_RE.findall(remove_diacritics(text))
        words = AR_LETTER_RE.findall(remove_diacritics(text))
        letters_count = len(AR_CHAR_RE.findall(remove_diacritics(text)))
        words_count = len(words)
        abjad_total = sum(ABJAD.get(ch,0) for ch in AR_CHAR_RE.findall(remove_diacritics(text)))
        dots_total = sum(DOTS.get(ch,0) for ch in AR_CHAR_RE.findall(remove_diacritics(text)))
        harakat_count = count_harakat(text)
        c.execute('INSERT INTO verses (surah,ayah,text_uthmani,text_plain,letters_count,words_count,abjad_total,dots_total,harakat_count) VALUES (?,?,?,?,?,?,?,?,?)',
                  (surah,ayah,text,text_plain,letters_count,words_count,abjad_total,dots_total,harakat_count))
        vid = c.lastrowid
        lf = Counter(AR_CHAR_RE.findall(remove_diacritics(text)))
        for L,cnt in lf.items():
            c.execute('INSERT INTO letter_freq (verse_id, letter, cnt) VALUES (?,?,?)', (vid,L,cnt))
        wf = Counter(words)
        for w,cnt in wf.items():
            c.execute('INSERT INTO word_freq (verse_id, word, cnt) VALUES (?,?,?)', (vid,w,cnt))
    conn.commit()
    c.execute('DROP TABLE IF EXISTS surah_stats')
    c.execute('CREATE TABLE surah_stats (surah INTEGER PRIMARY KEY, verses_count INTEGER, letters_count INTEGER, words_count INTEGER, abjad_total INTEGER, dots_total INTEGER, harakat_count INTEGER)')
    suras = sorted(set(s for s,_,_ in verses))
    for s in suras:
        rows = c.execute('SELECT COUNT(*), SUM(letters_count), SUM(words_count), SUM(abjad_total), SUM(dots_total), SUM(harakat_count) FROM verses WHERE surah=?', (s,)).fetchone()
        c.execute('INSERT INTO surah_stats (surah,verses_count,letters_count,words_count,abjad_total,dots_total,harakat_count) VALUES (?,?,?,?,?,?,?)', (s,)+rows)
    conn.commit()
    conn.close()
    print("Built DB:", db_path)

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python3 build_db.py quran.csv quran.db")
        sys.exit(1)
    build_db(sys.argv[1], sys.argv[2])
