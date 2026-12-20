// claimtext.js: the words of the "On it" flow in the staff's own languages (pack 23). One table, used by the engine
// (the posts it drafts for the staff chat, core/conversation.js and core/monitor.js), by the claim page (claim.html)
// and by the claim Edge Function (the notices it drafts). Pure: no imports, no I/O.
// Languages: English, Spanish, French, Tagalog, Portuguese, German, Italian. Task and place stay as the hotel wrote them.

export const CLAIM_LANGS = { en: 'English', es: 'Español', fr: 'Français', tl: 'Tagalog', pt: 'Português', de: 'Deutsch', it: 'Italiano' };
// Where an approved message's On it link goes. Replaced when the message is approved (the link is signed then).
export const CLAIM_SLOT = '{{claim}}';

const T = {
  en: {
    chooseOther: 'Choose someone',
    newJob: 'New job', needs: 'needs someone', tapOnIt: 'Tap On it if you can take it:', forName: 'is for {name}. {name}, tap On it when you start, or hand it off:',
    stillNobody: 'Still nobody on', whoCan: 'Who can take it? Tap On it:', again: 'needs someone again', replyHint: 'Or reply "on it" here.',
    isOnIt: '{name} is on it:', handedTo: '{from} handed {job} to {to}.', handedBack: '{from} handed {job} back.', swapped: '{a} and {b} swapped jobs:', toStart: '{name}, tap On it when you start:',
    urgent: 'urgent', high: 'high priority',
    onIt: 'On it', who: 'Who is going?', pick: 'Choose your name', firstWins: 'First tap wins. Your manager sees it at once.', sinceAt: 'since {time}',
    jobFor: 'This job is for {name}.', iAm: "I'm {name}: On it", youOnIt: 'You are on it', claimed: '{name} is on it',
    handOff: 'Hand off', toAnyone: 'Anyone (post it again)', toPerson: 'A named person', swapWith: 'Swap with', theirJob: 'and you take', nothingBack: 'nothing in return',
    reason: 'Why? (optional)', closer: 'Someone is closer', break: 'On a break', busy: 'Too busy', other: 'Other', send: 'Hand it off', cancel: 'Keep it',
    handedAnyone: 'Handed back. Your manager approves the new post to the team.', handedName: 'Handed to {name}.',
    swapAsk: 'Send this link to {name}. Nothing changes until they say yes.', share: 'Share', copy: 'Copy link', copied: 'Link copied',
    swapTitle: '{name} asks to swap', youTake: 'You take', theyTake: '{name} takes', yesSwap: 'Yes, swap', noSwap: 'No thanks',
    swapDone: 'Swapped. You are on it.', swapNo: 'You said no. Nothing changed.', swapGone: 'This swap is no longer open.',
    done: 'This job is done. Thank you.', cancelled: 'This job was cancelled.', waiting: 'This job is on hold for now.',
    expired: 'This link has expired. Ask your manager for a new one.', invalid: 'This link is not valid.', busyTry: 'Too many taps just now. Wait a minute and try again.',
    offline: 'Not sent: no connection. Check the internet and tap again.', taken: 'Too late: {name} is already on it.', notYours: 'Only {name} can hand this job off, from their own phone.',
    test: 'Test job', privacy: 'No sign-in, nothing tracked. Your name is kept with the job so the manager knows who is doing it.', loading: 'Opening the job…', demo: 'Demo hotel: nothing here reaches anyone.',
  },
  es: {
    chooseOther: 'Elige a alguien',
    newJob: 'Trabajo nuevo', needs: 'necesita a alguien', tapOnIt: 'Toca «Voy» si puedes hacerlo:', forName: 'es para {name}. {name}, toca «Voy» cuando empieces, o pásalo:',
    stillNobody: 'Todavía nadie en', whoCan: '¿Quién puede? Toca «Voy»:', again: 'necesita a alguien otra vez', replyHint: 'O responde "voy" aquí.',
    isOnIt: '{name} va:', handedTo: '{from} pasó {job} a {to}.', handedBack: '{from} devolvió {job}.', swapped: '{a} y {b} cambiaron trabajos:', toStart: '{name}, toca «Voy» cuando empieces:',
    urgent: 'urgente', high: 'prioridad alta',
    onIt: 'Voy', who: '¿Quién va?', pick: 'Elige tu nombre', firstWins: 'Gana el primero que toca. Tu gerente lo ve al instante.', sinceAt: 'desde las {time}',
    jobFor: 'Este trabajo es para {name}.', iAm: 'Soy {name}: Voy', youOnIt: 'Lo estás haciendo tú', claimed: '{name} lo está haciendo',
    handOff: 'Pasarlo', toAnyone: 'A cualquiera (publicarlo otra vez)', toPerson: 'A una persona', swapWith: 'Cambiar con', theirJob: 'y tú haces', nothingBack: 'nada a cambio',
    reason: '¿Por qué? (opcional)', closer: 'Alguien está más cerca', break: 'En mi descanso', busy: 'Demasiado ocupado', other: 'Otro motivo', send: 'Pasarlo', cancel: 'Me lo quedo',
    handedAnyone: 'Devuelto. Tu gerente aprueba la nueva publicación al equipo.', handedName: 'Pasado a {name}.',
    swapAsk: 'Envía este enlace a {name}. Nada cambia hasta que diga que sí.', share: 'Compartir', copy: 'Copiar enlace', copied: 'Enlace copiado',
    swapTitle: '{name} pide cambiar', youTake: 'Tú haces', theyTake: '{name} hace', yesSwap: 'Sí, cambiar', noSwap: 'No, gracias',
    swapDone: 'Cambiado. Lo estás haciendo tú.', swapNo: 'Dijiste que no. Nada cambió.', swapGone: 'Este cambio ya no está abierto.',
    done: 'Este trabajo está hecho. Gracias.', cancelled: 'Este trabajo se canceló.', waiting: 'Este trabajo está en espera.',
    expired: 'Este enlace caducó. Pide uno nuevo a tu gerente.', invalid: 'Este enlace no es válido.', busyTry: 'Demasiados toques ahora. Espera un minuto y vuelve a intentarlo.',
    offline: 'No enviado: sin conexión. Revisa internet y toca otra vez.', taken: 'Tarde: {name} ya lo está haciendo.', notYours: 'Solo {name} puede pasar este trabajo, desde su propio teléfono.',
    test: 'Trabajo de prueba', privacy: 'Sin iniciar sesión, sin rastreo. Tu nombre queda con el trabajo para que el gerente sepa quién lo hace.', loading: 'Abriendo el trabajo…', demo: 'Hotel de demostración: nada de aquí llega a nadie.',
  },
  fr: {
    chooseOther: 'Choisir quelqu’un',
    newJob: 'Nouvelle tâche', needs: 'a besoin de quelqu’un', tapOnIt: 'Touchez « J’y vais » si vous pouvez la prendre :', forName: 'est pour {name}. {name}, touchez « J’y vais » en commençant, ou passez-la :',
    stillNobody: 'Toujours personne sur', whoCan: 'Qui peut la prendre ? Touchez « J’y vais » :', again: 'a de nouveau besoin de quelqu’un', replyHint: 'Ou répondez « j’y vais » ici.',
    isOnIt: '{name} s’en occupe :', handedTo: '{from} a passé {job} à {to}.', handedBack: '{from} a rendu {job}.', swapped: '{a} et {b} ont échangé leurs tâches :', toStart: '{name}, touchez « J’y vais » en commençant :',
    urgent: 'urgent', high: 'priorité haute',
    onIt: 'J’y vais', who: 'Qui y va ?', pick: 'Choisissez votre nom', firstWins: 'Le premier qui touche la prend. Votre responsable le voit tout de suite.', sinceAt: 'depuis {time}',
    jobFor: 'Cette tâche est pour {name}.', iAm: 'Je suis {name} : j’y vais', youOnIt: 'Vous vous en occupez', claimed: '{name} s’en occupe',
    handOff: 'Passer', toAnyone: 'À n’importe qui (la reposter)', toPerson: 'À une personne', swapWith: 'Échanger avec', theirJob: 'et vous prenez', nothingBack: 'rien en échange',
    reason: 'Pourquoi ? (facultatif)', closer: 'Quelqu’un est plus près', break: 'En pause', busy: 'Trop occupé', other: 'Autre', send: 'La passer', cancel: 'Je la garde',
    handedAnyone: 'Rendue. Votre responsable approuve le nouveau message à l’équipe.', handedName: 'Passée à {name}.',
    swapAsk: 'Envoyez ce lien à {name}. Rien ne change tant qu’il ou elle ne dit pas oui.', share: 'Partager', copy: 'Copier le lien', copied: 'Lien copié',
    swapTitle: '{name} propose un échange', youTake: 'Vous prenez', theyTake: '{name} prend', yesSwap: 'Oui, échanger', noSwap: 'Non merci',
    swapDone: 'Échangé. Vous vous en occupez.', swapNo: 'Vous avez dit non. Rien n’a changé.', swapGone: 'Cet échange n’est plus ouvert.',
    done: 'Cette tâche est faite. Merci.', cancelled: 'Cette tâche a été annulée.', waiting: 'Cette tâche est en attente.',
    expired: 'Ce lien a expiré. Demandez-en un nouveau à votre responsable.', invalid: 'Ce lien n’est pas valide.', busyTry: 'Trop de touches à l’instant. Attendez une minute et réessayez.',
    offline: 'Non envoyé : pas de connexion. Vérifiez internet et touchez à nouveau.', taken: 'Trop tard : {name} s’en occupe déjà.', notYours: 'Seul(e) {name} peut passer cette tâche, depuis son téléphone.',
    test: 'Tâche de test', privacy: 'Sans connexion, sans suivi. Votre nom reste avec la tâche pour que le responsable sache qui la fait.', loading: 'Ouverture de la tâche…', demo: 'Hôtel de démonstration : rien ici n’atteint personne.',
  },
  tl: {
    chooseOther: 'Pumili ng tao',
    newJob: 'Bagong trabaho', needs: 'kailangan ng tao', tapOnIt: 'I-tap ang "Ako na" kung kaya mo:', forName: 'ay para kay {name}. {name}, i-tap ang "Ako na" pagsimula mo, o ipasa ito:',
    stillNobody: 'Wala pa ring kumuha sa', whoCan: 'Sino ang kaya? I-tap ang "Ako na":', again: 'kailangan ulit ng tao', replyHint: 'O sumagot ng "ako na" dito.',
    isOnIt: 'Si {name} na ang bahala:', handedTo: 'Ipinasa ni {from} ang {job} kay {to}.', handedBack: 'Ibinalik ni {from} ang {job}.', swapped: 'Nagpalit ng trabaho sina {a} at {b}:', toStart: '{name}, i-tap ang "Ako na" pagsimula mo:',
    urgent: 'apurahan', high: 'mataas na prayoridad',
    onIt: 'Ako na', who: 'Sino ang pupunta?', pick: 'Piliin ang pangalan mo', firstWins: 'Ang unang mag-tap ang kukuha. Makikita agad ng manager mo.', sinceAt: 'mula {time}',
    jobFor: 'Ang trabahong ito ay para kay {name}.', iAm: 'Ako si {name}: Ako na', youOnIt: 'Ikaw na ang gumagawa', claimed: 'Si {name} na ang gumagawa',
    handOff: 'Ipasa', toAnyone: 'Kahit sino (i-post ulit)', toPerson: 'Sa isang tao', swapWith: 'Makipagpalit kay', theirJob: 'at kukunin mo ang', nothingBack: 'walang kapalit',
    reason: 'Bakit? (hindi kailangan)', closer: 'May mas malapit', break: 'Naka-break', busy: 'Masyadong abala', other: 'Iba pa', send: 'Ipasa na', cancel: 'Akin pa rin',
    handedAnyone: 'Naibalik na. Aaprubahan ng manager mo ang bagong post sa team.', handedName: 'Naipasa kay {name}.',
    swapAsk: 'Ipadala ang link na ito kay {name}. Walang magbabago hangga’t hindi siya pumapayag.', share: 'Ibahagi', copy: 'Kopyahin ang link', copied: 'Nakopya ang link',
    swapTitle: 'Gustong makipagpalit ni {name}', youTake: 'Kukunin mo', theyTake: 'Kukunin ni {name}', yesSwap: 'Oo, magpalit', noSwap: 'Hindi, salamat',
    swapDone: 'Nagpalit na. Ikaw na ang gumagawa.', swapNo: 'Tumanggi ka. Walang nagbago.', swapGone: 'Sarado na ang palitang ito.',
    done: 'Tapos na ang trabahong ito. Salamat.', cancelled: 'Kinansela ang trabahong ito.', waiting: 'Naka-hold muna ang trabahong ito.',
    expired: 'Nag-expire na ang link na ito. Humingi ng bago sa manager mo.', invalid: 'Hindi valid ang link na ito.', busyTry: 'Masyadong maraming tap ngayon. Maghintay ng isang minuto at subukan ulit.',
    offline: 'Hindi naipadala: walang koneksyon. Tingnan ang internet at i-tap ulit.', taken: 'Huli na: si {name} na ang gumagawa.', notYours: 'Si {name} lang ang makakapasa nito, mula sa sarili niyang telepono.',
    test: 'Pansubok na trabaho', privacy: 'Walang sign-in, walang tracking. Naka-save ang pangalan mo sa trabaho para alam ng manager kung sino ang gumagawa.', loading: 'Binubuksan ang trabaho…', demo: 'Demo na hotel: walang naaabot dito.',
  },
  pt: {
    chooseOther: 'Escolha alguém',
    newJob: 'Trabalho novo', needs: 'precisa de alguém', tapOnIt: 'Toque em «Vou» se puder fazer:', forName: 'é para {name}. {name}, toque em «Vou» quando começar, ou passe adiante:',
    stillNobody: 'Ainda ninguém em', whoCan: 'Quem pode? Toque em «Vou»:', again: 'precisa de alguém outra vez', replyHint: 'Ou responda "vou" aqui.',
    isOnIt: '{name} está indo:', handedTo: '{from} passou {job} para {to}.', handedBack: '{from} devolveu {job}.', swapped: '{a} e {b} trocaram de trabalho:', toStart: '{name}, toque em «Vou» quando começar:',
    urgent: 'urgente', high: 'prioridade alta',
    onIt: 'Vou', who: 'Quem vai?', pick: 'Escolha o seu nome', firstWins: 'Quem tocar primeiro fica com ele. O seu gerente vê na hora.', sinceAt: 'desde {time}',
    jobFor: 'Este trabalho é para {name}.', iAm: 'Sou {name}: Vou', youOnIt: 'Você está fazendo', claimed: '{name} está fazendo',
    handOff: 'Passar', toAnyone: 'Para qualquer um (publicar de novo)', toPerson: 'Para uma pessoa', swapWith: 'Trocar com', theirJob: 'e você faz', nothingBack: 'nada em troca',
    reason: 'Por quê? (opcional)', closer: 'Alguém está mais perto', break: 'No intervalo', busy: 'Muito ocupado', other: 'Outro', send: 'Passar adiante', cancel: 'Fico com ele',
    handedAnyone: 'Devolvido. O seu gerente aprova a nova publicação para a equipe.', handedName: 'Passado para {name}.',
    swapAsk: 'Envie este link para {name}. Nada muda até dizer sim.', share: 'Compartilhar', copy: 'Copiar link', copied: 'Link copiado',
    swapTitle: '{name} pede para trocar', youTake: 'Você faz', theyTake: '{name} faz', yesSwap: 'Sim, trocar', noSwap: 'Não, obrigado',
    swapDone: 'Trocado. Você está fazendo.', swapNo: 'Você disse não. Nada mudou.', swapGone: 'Esta troca já não está aberta.',
    done: 'Este trabalho está feito. Obrigado.', cancelled: 'Este trabalho foi cancelado.', waiting: 'Este trabalho está em espera.',
    expired: 'Este link expirou. Peça um novo ao seu gerente.', invalid: 'Este link não é válido.', busyTry: 'Muitos toques agora. Espere um minuto e tente de novo.',
    offline: 'Não enviado: sem conexão. Verifique a internet e toque de novo.', taken: 'Tarde demais: {name} já está fazendo.', notYours: 'Só {name} pode passar este trabalho, do próprio telefone.',
    test: 'Trabalho de teste', privacy: 'Sem login, sem rastreio. O seu nome fica com o trabalho para o gerente saber quem está fazendo.', loading: 'Abrindo o trabalho…', demo: 'Hotel de demonstração: nada aqui chega a ninguém.',
  },
  de: {
    chooseOther: 'Jemanden wählen',
    newJob: 'Neuer Auftrag', needs: 'braucht jemanden', tapOnIt: 'Tippe auf «Mach ich», wenn du ihn übernehmen kannst:', forName: 'ist für {name}. {name}, tippe auf «Mach ich», wenn du anfängst, oder gib ihn ab:',
    stillNobody: 'Noch niemand bei', whoCan: 'Wer kann? Tippe auf «Mach ich»:', again: 'braucht wieder jemanden', replyHint: 'Oder antworte hier mit "mach ich".',
    isOnIt: '{name} übernimmt:', handedTo: '{from} hat {job} an {to} abgegeben.', handedBack: '{from} hat {job} zurückgegeben.', swapped: '{a} und {b} haben getauscht:', toStart: '{name}, tippe auf «Mach ich», wenn du anfängst:',
    urgent: 'dringend', high: 'hohe Priorität',
    onIt: 'Mach ich', who: 'Wer geht hin?', pick: 'Wähle deinen Namen', firstWins: 'Wer zuerst tippt, bekommt ihn. Deine Leitung sieht es sofort.', sinceAt: 'seit {time}',
    jobFor: 'Dieser Auftrag ist für {name}.', iAm: 'Ich bin {name}: Mach ich', youOnIt: 'Du machst es', claimed: '{name} macht es',
    handOff: 'Abgeben', toAnyone: 'An alle (neu posten)', toPerson: 'An eine Person', swapWith: 'Tauschen mit', theirJob: 'und du übernimmst', nothingBack: 'nichts dafür',
    reason: 'Warum? (freiwillig)', closer: 'Jemand ist näher', break: 'In der Pause', busy: 'Zu viel zu tun', other: 'Anderes', send: 'Abgeben', cancel: 'Behalten',
    handedAnyone: 'Zurückgegeben. Deine Leitung gibt den neuen Post an das Team frei.', handedName: 'An {name} abgegeben.',
    swapAsk: 'Schick diesen Link an {name}. Erst wenn ja gesagt wird, ändert sich etwas.', share: 'Teilen', copy: 'Link kopieren', copied: 'Link kopiert',
    swapTitle: '{name} möchte tauschen', youTake: 'Du übernimmst', theyTake: '{name} übernimmt', yesSwap: 'Ja, tauschen', noSwap: 'Nein, danke',
    swapDone: 'Getauscht. Du machst es.', swapNo: 'Du hast nein gesagt. Nichts hat sich geändert.', swapGone: 'Dieser Tausch ist nicht mehr offen.',
    done: 'Dieser Auftrag ist erledigt. Danke.', cancelled: 'Dieser Auftrag wurde abgesagt.', waiting: 'Dieser Auftrag wartet gerade.',
    expired: 'Dieser Link ist abgelaufen. Bitte deine Leitung um einen neuen.', invalid: 'Dieser Link ist nicht gültig.', busyTry: 'Gerade zu viele Tipps. Warte eine Minute und versuch es noch einmal.',
    offline: 'Nicht gesendet: keine Verbindung. Prüfe das Internet und tippe noch einmal.', taken: 'Zu spät: {name} macht es schon.', notYours: 'Nur {name} kann diesen Auftrag abgeben, vom eigenen Telefon.',
    test: 'Testauftrag', privacy: 'Ohne Anmeldung, ohne Tracking. Dein Name bleibt beim Auftrag, damit die Leitung weiß, wer ihn macht.', loading: 'Auftrag wird geöffnet…', demo: 'Demo-Hotel: nichts hier erreicht jemanden.',
  },
  it: {
    chooseOther: 'Scegli qualcuno',
    newJob: 'Nuovo lavoro', needs: 'serve qualcuno', tapOnIt: 'Tocca «Vado io» se puoi farlo:', forName: 'è per {name}. {name}, tocca «Vado io» quando inizi, o passalo:',
    stillNobody: 'Ancora nessuno su', whoCan: 'Chi può? Tocca «Vado io»:', again: 'serve di nuovo qualcuno', replyHint: 'Oppure rispondi "vado io" qui.',
    isOnIt: '{name} ci pensa:', handedTo: '{from} ha passato {job} a {to}.', handedBack: '{from} ha restituito {job}.', swapped: '{a} e {b} si sono scambiati i lavori:', toStart: '{name}, tocca «Vado io» quando inizi:',
    urgent: 'urgente', high: 'priorità alta',
    onIt: 'Vado io', who: 'Chi va?', pick: 'Scegli il tuo nome', firstWins: 'Vince chi tocca per primo. Il tuo responsabile lo vede subito.', sinceAt: 'dalle {time}',
    jobFor: 'Questo lavoro è per {name}.', iAm: 'Sono {name}: vado io', youOnIt: 'Ci stai pensando tu', claimed: '{name} ci sta pensando',
    handOff: 'Passa', toAnyone: 'A chiunque (ripubblicalo)', toPerson: 'A una persona', swapWith: 'Scambia con', theirJob: 'e tu fai', nothingBack: 'niente in cambio',
    reason: 'Perché? (facoltativo)', closer: 'Qualcuno è più vicino', break: 'In pausa', busy: 'Troppo impegnato', other: 'Altro', send: 'Passalo', cancel: 'Lo tengo',
    handedAnyone: 'Restituito. Il tuo responsabile approva il nuovo messaggio al team.', handedName: 'Passato a {name}.',
    swapAsk: 'Manda questo link a {name}. Non cambia nulla finché non dice sì.', share: 'Condividi', copy: 'Copia link', copied: 'Link copiato',
    swapTitle: '{name} chiede uno scambio', youTake: 'Tu fai', theyTake: '{name} fa', yesSwap: 'Sì, scambia', noSwap: 'No, grazie',
    swapDone: 'Scambiato. Ci stai pensando tu.', swapNo: 'Hai detto no. Non è cambiato nulla.', swapGone: 'Questo scambio non è più aperto.',
    done: 'Questo lavoro è fatto. Grazie.', cancelled: 'Questo lavoro è stato annullato.', waiting: 'Questo lavoro è in attesa.',
    expired: 'Questo link è scaduto. Chiedine uno nuovo al tuo responsabile.', invalid: 'Questo link non è valido.', busyTry: 'Troppi tocchi adesso. Aspetta un minuto e riprova.',
    offline: 'Non inviato: nessuna connessione. Controlla internet e tocca di nuovo.', taken: 'Troppo tardi: {name} ci sta già pensando.', notYours: 'Solo {name} può passare questo lavoro, dal proprio telefono.',
    test: 'Lavoro di prova', privacy: 'Senza accesso, senza tracciamento. Il tuo nome resta col lavoro così il responsabile sa chi lo fa.', loading: 'Apro il lavoro…', demo: 'Hotel demo: niente di qui raggiunge qualcuno.',
  },
};

export const langOf = (l) => (T[String(l || '').toLowerCase().slice(0, 2)] ? String(l).toLowerCase().slice(0, 2) : 'en');
// One phrase in one language, with {name} style blanks filled. Unknown language: English.
export function say(lang, key, vars = {}) {
  const s = T[langOf(lang)][key] ?? T.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : String(vars[k]))).replace(/\.\./g, '.'); // "Sam F." + "." once
}
// The languages a post is written in: the chat's own list, else English. At most three, English never doubled.
export function postLangs(list) {
  const out = [];
  for (const l of Array.isArray(list) ? list : []) { const x = langOf(l); if (!out.includes(x)) out.push(x); }
  return (out.length ? out : ['en']).slice(0, 3);
}

// "T-1042 · Room 12 · Fix AC" (+ urgent / high priority in the first language).
export const jobLine = ({ no, where, task }) => [no ? `T-${no}` : '', where, task].filter(Boolean).join(' · ');
const prio = (langs, p) => (p === 'urgent' || p === 'high' ? ` (${say(langs[0], p)})` : '');

// The post that offers a job to the staff chat. kind: 'claim_post' (new), 'claim_reminder' (nobody took it yet),
// 'claim_repost' (handed back). assignee: a first name when Nudge already gave it to someone (auto / round robin).
// The On it link goes where CLAIM_SLOT is, once a person approves the message.
export function postBody({ langs, no, where, task, priority = 'normal', kind = 'claim_post', assignee = null }) {
  const L = postLangs(langs);
  const job = jobLine({ no, where, task });
  const head = kind === 'claim_reminder' ? `${say(L[0], 'stillNobody')} ${job}${prio(L, priority)}`
    : kind === 'claim_repost' ? `${job}${prio(L, priority)}: ${say(L[0], 'again')}`
    : assignee ? `${job}${prio(L, priority)} ${say(L[0], 'forName', { name: assignee })}`
    : `${say(L[0], 'newJob')}: ${job}${prio(L, priority)}`;
  const ask = (l) => (assignee && kind === 'claim_post' ? say(l, 'forName', { name: assignee }).replace(/^[^.]*\.\s*/, '') : say(l, kind === 'claim_reminder' ? 'whoCan' : 'tapOnIt'));
  const lines = [head];
  if (!(assignee && kind === 'claim_post')) lines.push(ask(L[0]));
  for (const l of L.slice(1)) lines.push(ask(l));
  lines.push(CLAIM_SLOT, say(L[0], 'replyHint'));
  return lines.join('\n');
}

// A short notice for the staff chat after something happened on the claim page. kind: 'claimed' | 'handed_to'
// | 'handed_back' | 'swapped'. Only the first language carries the names; each extra language repeats the line.
export function noticeBody({ langs, kind, name, from, to, a, b, no, where, task, other = null, link = false }) {
  const L = postLangs(langs);
  const job = jobLine({ no, where, task });
  const line = (l) => {
    if (kind === 'claimed') return `${say(l, 'isOnIt', { name })} ${job}`;
    if (kind === 'handed_to') return `${say(l, 'handedTo', { from, to, job })}`;
    if (kind === 'handed_back') return `${say(l, 'handedBack', { from, job })}`;
    if (kind === 'swapped') return `${say(l, 'swapped', { a, b })} ${job}${other ? ` / ${jobLine(other)}` : ''}`;
    return job;
  };
  const lines = L.map(line);
  if (kind === 'handed_to' && link) lines.push(say(L[0], 'toStart', { name: to }), CLAIM_SLOT);
  return lines.join('\n');
}

// The words of the claim page, in one language (claim.html asks for one table).
export const pageWords = (lang) => ({ ...T.en, ...T[langOf(lang)] });
