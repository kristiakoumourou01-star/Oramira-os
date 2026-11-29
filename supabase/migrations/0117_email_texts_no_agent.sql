-- Τα email δεν γράφουν «Είμαι ο/η {{agent}}» (για αυτόματα θα έβγαινε το όνομα της εταιρείας)
-- και δεν επαναλαμβάνουν το όνομα πάνω από την υπογραφή.
update message_templates set body = replace(body, '<p>{{agent}}</p>', '') where channel='email' and key like 'stage_%';
update message_templates set body = replace(body, 'Είμαι ο/η {{agent}} από την Oramira και θα χαρώ να σας βοηθήσω να βρείτε το σωστό ακίνητο.', 'Η ομάδα της Oramira θα χαρεί να σας βοηθήσει να βρείτε το σωστό ακίνητο.') where channel='email' and key='first_contact' and audience='el';
update message_templates set body = replace(body, 'I am {{agent}} from Oramira and I will be happy to help you find the right property.', 'The Oramira team will be happy to help you find the right property.') where channel='email' and key='first_contact' and audience='en';
update message_templates set body = replace(body, 'Меня зовут {{agent}}, я представляю Oramira и с радостью помогу Вам подобрать подходящую недвижимость.', 'Команда Oramira с радостью поможет Вам подобрать подходящую недвижимость.') where channel='email' and key='first_contact' and audience='ru';
