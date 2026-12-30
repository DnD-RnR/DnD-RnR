# Powiadamianie o awariach

**Status: propozycja.** Niczego nie włączono ani nie zmieniono w Vercelu. Ceny sprawdzono 29 grudnia 2026.

## Co działa dziś

- Awaria trafia do logów Vercela z kodem zgłoszenia, bez danych graczy. **Nikt nie dostaje powiadomienia.**
- Logi szybko znikają: po godzinie w planie Hobby, po dniu w Pro. Kod zgłoszenia trzeba więc sprawdzić od razu.
- `/api/health` odczytuje teraz bazę najwyżej raz na 15 sekund. Wcześniej uruchomiony serwer odpowiadał „ready” także po utracie bazy. Adres nie wykryje uszkodzonych danych gry, tylko brak dostępu do bazy.

## Możliwości

| | Co wykrywa | Koszt | Ograniczenia |
|---|---|---|---|
| Zewnętrzny monitoring, np. [UptimeRobot](https://uptimerobot.com/pricing/) | brak strony, API lub bazy | 0 zł w darmowym planie, sprawdzanie co 5 minut, e-mail | nie widzi pojedynczych błędów; sprawdź warunki darmowego planu |
| [Alerty Vercela](https://vercel.com/changelog/anomaly-alerts-ga) | nagły wzrost błędów 5xx; e-mail, Slack, webhook | wymagają planu Pro i [Observability Plus](https://vercel.com/docs/observability/observability-plus): 1,20 USD za milion zdarzeń, bez opłaty stałej, oraz ceny samego planu Pro | niedostępne w planie Hobby; przy małym ruchu pojedynczy błąd może nie wywołać alertu |
| [Przesyłanie logów](https://vercel.com/docs/drains) (Drains) do osobnej usługi | każdą zalogowaną awarię | od planu Pro, 0,50 USD za GB, oraz ewentualny koszt usługi | logi trafiają do kolejnej firmy |
| Zaplanowane zadanie GitHub Actions | to samo co monitoring zewnętrzny | nie potwierdzono limitów w dokumentacji | [wyłącza się po 60 dniach bez zmian](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) w publicznym repozytorium; e-mail dostaje tylko autor harmonogramu |

## Rekomendacja

1. **Teraz:** darmowy monitoring zewnętrzny adresu `https://dnd-rnr.vercel.app/api/health` co 5 minut, z e-mailem do obu współtwórców. Szukany tekst: `"ok":true`. Nie wymaga zmian w aplikacji ani dostępu do Vercela. Usługa poznaje tylko publiczny adres i wasze adresy e-mail.
2. **Alerty Vercela** tylko wtedy, gdy projekt ma już plan Pro. Dla samych alertów nie warto go kupować.

Sprawdzanie co 5 minut to około 288 odczytów Firestore dziennie z darmowego limitu 50 000. Ta wersja działa na produkcji od 29 grudnia 2026, więc można je włączyć. Poprzednia po każdym uśpieniu serwera wczytywała całą bazę, około 330 rekordów. W najgorszym razie było to 95 000 odczytów dziennie, czyli więcej niż darmowy limit.

## Do decyzji

- [ ] Czy założyć monitoring zewnętrzny i na czyje konto
- [ ] Kto dostaje powiadomienia
- [ ] Jaki plan Vercela ma projekt. Sprawdza to właściciel konta Vercel
