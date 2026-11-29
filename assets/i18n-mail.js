// Draco Retro website — e-mail links of the Draco account (plan phase 2): address confirmation, forgotten password.
// Shown only once the site's server sends e-mails (GET /api/status → mail: true). Loaded after i18n-bot.js.
'use strict';
(() => {
const add = (lang, texts) => Object.assign(I18N[lang], texts);
const server = (lang, pairs) => (SERVER_MESSAGES[lang] = [...pairs, ...(SERVER_MESSAGES[lang] || [])]);

add('fr', {
  'acc.gamePwCurrent': 'Mot de passe actuel du compte de jeu {name} (ou celui de ton compte Draco) :',
  'mail.forgot': 'Mot de passe oublié ?', 'mail.forgotH': 'Mot de passe oublié',
  'mail.forgotP': 'Indique l’adresse de ton compte Draco : un lien pour choisir un nouveau mot de passe t’est envoyé (valable 1 heure).',
  'mail.send': 'Envoyer le lien', 'mail.back': 'Retour à la connexion',
  'mail.forgotSent': 'Si un compte Draco utilise cette adresse, un e-mail vient de partir. Pense à regarder dans les indésirables.',
  'mail.resetH': 'Nouveau mot de passe', 'mail.resetP': 'Choisis le nouveau mot de passe de ton compte Draco (8 caractères minimum, sans espace). Tes autres sessions (launcher, téléphone) seront fermées.',
  'mail.resetSave': 'Enregistrer le mot de passe', 'mail.resetOk': 'Mot de passe changé : tu es connecté.',
  'mail.verifyOk': 'Adresse e-mail confirmée, merci !',
  'mail.verifyH': 'Confirme ton adresse e-mail', 'mail.verifyP': 'Un lien de confirmation a été envoyé à {email}. Il protège ton compte et débloque les récompenses gratuites (loterie, votes).',
  'mail.resend': 'Renvoyer le lien', 'mail.resent': 'Lien de confirmation envoyé à {email}.',
  'mail.regSent': 'Un e-mail de confirmation est parti à {email} : clique sur le lien qu’il contient.',
  'mail.regFailed': 'L’e-mail de confirmation n’a pas pu partir : renvoie-le depuis la page Mon compte.',
});
add('en', {
  'acc.gamePwCurrent': 'Current password of the game account {name} (or the one of your Draco account):',
  'mail.forgot': 'Forgot your password?', 'mail.forgotH': 'Forgotten password',
  'mail.forgotP': 'Enter the address of your Draco account: we send you a link to choose a new password (valid for 1 hour).',
  'mail.send': 'Send the link', 'mail.back': 'Back to sign-in',
  'mail.forgotSent': 'If a Draco account uses this address, an e-mail is on its way. Check your spam folder too.',
  'mail.resetH': 'New password', 'mail.resetP': 'Choose the new password of your Draco account (8 characters minimum, no space). Your other sessions (launcher, phone) will be closed.',
  'mail.resetSave': 'Save the password', 'mail.resetOk': 'Password changed: you are signed in.',
  'mail.verifyOk': 'E-mail address confirmed, thank you!',
  'mail.verifyH': 'Confirm your e-mail address', 'mail.verifyP': 'A confirmation link was sent to {email}. It protects your account and unlocks the free rewards (lottery, votes).',
  'mail.resend': 'Send the link again', 'mail.resent': 'Confirmation link sent to {email}.',
  'mail.regSent': 'A confirmation e-mail was sent to {email}: click the link inside.',
  'mail.regFailed': 'The confirmation e-mail could not be sent: send it again from the My account page.',
});
add('es', {
  'acc.gamePwCurrent': 'Contraseña actual de la cuenta de juego {name} (o la de tu cuenta Draco):',
  'mail.forgot': '¿Olvidaste tu contraseña?', 'mail.forgotH': 'Contraseña olvidada',
  'mail.forgotP': 'Indica la dirección de tu cuenta Draco: te enviamos un enlace para elegir una nueva contraseña (válido 1 hora).',
  'mail.send': 'Enviar el enlace', 'mail.back': 'Volver a la conexión',
  'mail.forgotSent': 'Si una cuenta Draco usa esta dirección, acaba de salir un correo. Mira también en el correo no deseado.',
  'mail.resetH': 'Nueva contraseña', 'mail.resetP': 'Elige la nueva contraseña de tu cuenta Draco (8 caracteres mínimo, sin espacios). Tus otras sesiones (launcher, teléfono) se cerrarán.',
  'mail.resetSave': 'Guardar la contraseña', 'mail.resetOk': 'Contraseña cambiada: estás conectado.',
  'mail.verifyOk': '¡Dirección de correo confirmada, gracias!',
  'mail.verifyH': 'Confirma tu dirección de correo', 'mail.verifyP': 'Se ha enviado un enlace de confirmación a {email}. Protege tu cuenta y desbloquea las recompensas gratuitas (lotería, votos).',
  'mail.resend': 'Reenviar el enlace', 'mail.resent': 'Enlace de confirmación enviado a {email}.',
  'mail.regSent': 'Se ha enviado un correo de confirmación a {email}: haz clic en el enlace que contiene.',
  'mail.regFailed': 'No se pudo enviar el correo de confirmación: reenvíalo desde la página Mi cuenta.',
});
add('de', {
  'acc.gamePwCurrent': 'Aktuelles Passwort des Spielkontos {name} (oder das deines Draco-Kontos):',
  'mail.forgot': 'Passwort vergessen?', 'mail.forgotH': 'Passwort vergessen',
  'mail.forgotP': 'Gib die Adresse deines Draco-Kontos ein: Wir senden dir einen Link, um ein neues Passwort zu wählen (1 Stunde gültig).',
  'mail.send': 'Link senden', 'mail.back': 'Zurück zur Anmeldung',
  'mail.forgotSent': 'Wenn ein Draco-Konto diese Adresse nutzt, ist gerade eine E-Mail unterwegs. Sieh auch im Spam-Ordner nach.',
  'mail.resetH': 'Neues Passwort', 'mail.resetP': 'Wähle das neue Passwort deines Draco-Kontos (mindestens 8 Zeichen, ohne Leerzeichen). Deine anderen Sitzungen (Launcher, Handy) werden beendet.',
  'mail.resetSave': 'Passwort speichern', 'mail.resetOk': 'Passwort geändert: Du bist angemeldet.',
  'mail.verifyOk': 'E-Mail-Adresse bestätigt, danke!',
  'mail.verifyH': 'Bestätige deine E-Mail-Adresse', 'mail.verifyP': 'Ein Bestätigungslink wurde an {email} gesendet. Er schützt dein Konto und schaltet die kostenlosen Belohnungen frei (Lotterie, Votes).',
  'mail.resend': 'Link erneut senden', 'mail.resent': 'Bestätigungslink an {email} gesendet.',
  'mail.regSent': 'Eine Bestätigungs-E-Mail wurde an {email} gesendet: Klicke auf den Link darin.',
  'mail.regFailed': 'Die Bestätigungs-E-Mail konnte nicht gesendet werden: Sende sie auf der Seite Mein Konto erneut.',
});
add('it', {
  'acc.gamePwCurrent': 'Password attuale dell’account di gioco {name} (o quella del tuo account Draco):',
  'mail.forgot': 'Password dimenticata?', 'mail.forgotH': 'Password dimenticata',
  'mail.forgotP': 'Indica l’indirizzo del tuo account Draco: ti inviamo un link per scegliere una nuova password (valido 1 ora).',
  'mail.send': 'Invia il link', 'mail.back': 'Torna all’accesso',
  'mail.forgotSent': 'Se un account Draco usa questo indirizzo, è appena partita un’e-mail. Controlla anche lo spam.',
  'mail.resetH': 'Nuova password', 'mail.resetP': 'Scegli la nuova password del tuo account Draco (almeno 8 caratteri, senza spazi). Le altre sessioni (launcher, telefono) verranno chiuse.',
  'mail.resetSave': 'Salva la password', 'mail.resetOk': 'Password cambiata: sei connesso.',
  'mail.verifyOk': 'Indirizzo e-mail confermato, grazie!',
  'mail.verifyH': 'Conferma il tuo indirizzo e-mail', 'mail.verifyP': 'Un link di conferma è stato inviato a {email}. Protegge il tuo account e sblocca le ricompense gratuite (lotteria, voti).',
  'mail.resend': 'Invia di nuovo il link', 'mail.resent': 'Link di conferma inviato a {email}.',
  'mail.regSent': 'Un’e-mail di conferma è stata inviata a {email}: clicca sul link che contiene.',
  'mail.regFailed': 'Non è stato possibile inviare l’e-mail di conferma: inviala di nuovo dalla pagina Il mio account.',
});
add('pt', {
  'acc.gamePwCurrent': 'Palavra-passe atual da conta de jogo {name} (ou a da tua conta Draco):',
  'mail.forgot': 'Esqueceste a palavra-passe?', 'mail.forgotH': 'Palavra-passe esquecida',
  'mail.forgotP': 'Indica o endereço da tua conta Draco: enviamos-te uma ligação para escolheres uma nova palavra-passe (válida 1 hora).',
  'mail.send': 'Enviar a ligação', 'mail.back': 'Voltar à ligação à conta',
  'mail.forgotSent': 'Se uma conta Draco usar este endereço, acabou de sair um e-mail. Vê também no spam.',
  'mail.resetH': 'Nova palavra-passe', 'mail.resetP': 'Escolhe a nova palavra-passe da tua conta Draco (mínimo 8 caracteres, sem espaços). As tuas outras sessões (launcher, telemóvel) serão fechadas.',
  'mail.resetSave': 'Guardar a palavra-passe', 'mail.resetOk': 'Palavra-passe alterada: tens sessão iniciada.',
  'mail.verifyOk': 'Endereço de e-mail confirmado, obrigado!',
  'mail.verifyH': 'Confirma o teu endereço de e-mail', 'mail.verifyP': 'Foi enviada uma ligação de confirmação para {email}. Protege a tua conta e desbloqueia as recompensas gratuitas (lotaria, votos).',
  'mail.resend': 'Reenviar a ligação', 'mail.resent': 'Ligação de confirmação enviada para {email}.',
  'mail.regSent': 'Foi enviado um e-mail de confirmação para {email}: clica na ligação que contém.',
  'mail.regFailed': 'Não foi possível enviar o e-mail de confirmação: reenvia-o na página A minha conta.',
});

// Messages of the server about these links (site/lib/masters.mjs, mailer.mjs), translated by their beginning.
server('en', [['Mot de passe actuel incorrect', 'Wrong current password'], ['Mot de passe actuel demandé', 'Current password required'], ['Ce lien n’est plus valable', 'This link is no longer valid: ask for a new one.'], ['L’envoi d’e-mails n’est pas encore activé', 'E-mails are not enabled on this server yet.'],
  ['Trop d’e-mails envoyés aujourd’hui', 'Too many e-mails sent today: try again tomorrow.'], ['L’e-mail n’a pas pu partir', 'The e-mail could not be sent: try again later.'], ['Adresse e-mail invalide', 'Invalid e-mail address']]);
server('es', [['Mot de passe actuel incorrect', 'Contraseña actual incorrecta'], ['Mot de passe actuel demandé', 'Se necesita la contraseña actual'], ['Ce lien n’est plus valable', 'Este enlace ya no es válido: pide uno nuevo.'], ['L’envoi d’e-mails n’est pas encore activé', 'El envío de correos aún no está activado en este servidor.'],
  ['Trop d’e-mails envoyés aujourd’hui', 'Demasiados correos enviados hoy: vuelve a intentarlo mañana.'], ['L’e-mail n’a pas pu partir', 'No se pudo enviar el correo: inténtalo más tarde.'], ['Adresse e-mail invalide', 'Dirección de correo no válida']]);
server('de', [['Mot de passe actuel incorrect', 'Aktuelles Passwort falsch'], ['Mot de passe actuel demandé', 'Aktuelles Passwort erforderlich'], ['Ce lien n’est plus valable', 'Dieser Link ist nicht mehr gültig: Fordere einen neuen an.'], ['L’envoi d’e-mails n’est pas encore activé', 'Der E-Mail-Versand ist auf diesem Server noch nicht aktiviert.'],
  ['Trop d’e-mails envoyés aujourd’hui', 'Heute wurden zu viele E-Mails gesendet: Versuche es morgen erneut.'], ['L’e-mail n’a pas pu partir', 'Die E-Mail konnte nicht gesendet werden: Versuche es später erneut.'], ['Adresse e-mail invalide', 'Ungültige E-Mail-Adresse']]);
server('it', [['Mot de passe actuel incorrect', 'Password attuale errata'], ['Mot de passe actuel demandé', 'Serve la password attuale'], ['Ce lien n’est plus valable', 'Questo link non è più valido: richiedine uno nuovo.'], ['L’envoi d’e-mails n’est pas encore activé', 'L’invio di e-mail non è ancora attivo su questo server.'],
  ['Trop d’e-mails envoyés aujourd’hui', 'Troppe e-mail inviate oggi: riprova domani.'], ['L’e-mail n’a pas pu partir', 'Non è stato possibile inviare l’e-mail: riprova più tardi.'], ['Adresse e-mail invalide', 'Indirizzo e-mail non valido']]);
server('pt', [['Mot de passe actuel incorrect', 'Palavra-passe atual incorreta'], ['Mot de passe actuel demandé', 'É precisa a palavra-passe atual'], ['Ce lien n’est plus valable', 'Esta ligação já não é válida: pede uma nova.'], ['L’envoi d’e-mails n’est pas encore activé', 'O envio de e-mails ainda não está ativo neste servidor.'],
  ['Trop d’e-mails envoyés aujourd’hui', 'Demasiados e-mails enviados hoje: tenta novamente amanhã.'], ['L’e-mail n’a pas pu partir', 'Não foi possível enviar o e-mail: tenta mais tarde.'], ['Adresse e-mail invalide', 'Endereço de e-mail inválido']]);
})();
