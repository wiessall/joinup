<?php

declare(strict_types=1);

namespace Drupal\import_ird_jsons\Plugin\migrate\process;

use Drupal\Core\Entity\EntityStorageInterface;
use Drupal\Core\Entity\EntityFieldManagerInterface;
use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\Core\Plugin\ContainerFactoryPluginInterface;
use Drupal\migrate\Attribute\MigrateProcess;
use Drupal\migrate\MigrateExecutableInterface;
use Drupal\migrate\Plugin\MigrationInterface;
use Drupal\migrate\ProcessPluginBase;
use Drupal\migrate\Row;
use Drupal\node\NodeInterface;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Turns a record's contacts into contact_information nodes and returns their ids.
 *
 * Input is a list of contacts, each with any of name, email, url:
 *
 * @code
 * contact:
 *   plugin: ird_contacts
 *   source: contacts
 * @endcode
 *
 * A contact is matched by email, else by url; a name alone never matches (people share names), so a name-only
 * contact is always new. A matched contact only gets its empty fields filled, never overwritten; a title that is
 * just the email or url stand-in gives way to a name. New contacts get default_values (by default needs_update).
 * Returns NULL for no contacts, so null_coalesce can fall back.
 */
#[MigrateProcess(id: 'ird_contacts', handle_multiples: TRUE)]
final class IrdContacts extends ProcessPluginBase implements ContainerFactoryPluginInterface {

  public function __construct(
    array $configuration,
    $plugin_id,
    $plugin_definition,
    private readonly EntityTypeManagerInterface $entityTypeManager,
    private readonly EntityFieldManagerInterface $entityFieldManager,
  ) {
    $configuration += [
      'bundle' => 'contact_information',
      'default_values' => ['field_state' => 'needs_update'],
    ];
    parent::__construct($configuration, $plugin_id, $plugin_definition);
  }

  public static function create(ContainerInterface $container, array $configuration, $plugin_id, $plugin_definition, ?MigrationInterface $migration = NULL): self {
    return new self($configuration, $plugin_id, $plugin_definition, $container->get('entity_type.manager'), $container->get('entity_field.manager'));
  }

  /**
   * @return string[]|null
   */
  public function transform($value, MigrateExecutableInterface $migrate_executable, Row $row, $destination_property): ?array {
    $ids = [];
    foreach (is_array($value) ? $value : [] as $contact) {
      $parts = $this->parts((array) $contact);
      if (!$parts) {
        continue;
      }
      $node = $this->find($parts) ?? $this->storage()->create([
        'type' => $this->configuration['bundle'],
	'title' => mb_substr($parts['name'] ?? $parts['email'] ?? $parts['url'], 0, 255),
      ] + $this->configuration['default_values']);
      if ($this->fill($node, $parts) || $node->isNew()) {
        $node->save();
      }
      $ids[] = (string) $node->id();
    }
    return $ids ? array_values(array_unique($ids)) : NULL;
  }

  /**
   * Trimmed, non-empty parts; email lower-cased, url given a scheme (a link field renders nothing without one).
   */
  private function parts(array $contact): array {
    $parts = [];
    foreach (['name', 'email', 'url'] as $key) {
      $v = is_string($contact[$key] ?? NULL) ? trim($contact[$key]) : '';
      if ($v !== '') {
        $parts[$key] = match ($key) {
          'email' => mb_strtolower($v),
          'url' => preg_match('#^[a-z][a-z0-9+.-]*://#i', $v) ? $v : 'https://' . $v,
          default => $v,
        };
      }
    }
    return $parts;
  }

  private function find(array $parts): ?NodeInterface {
    foreach (['email' => 'email', 'url' => 'webpage.uri'] as $part => $field) {
      if (!isset($parts[$part]) || !$this->hasField(strtok($field, '.'))) {
        continue;
      }
      $ids = $this->storage()->getQuery()->accessCheck(FALSE)
        ->condition('type', $this->configuration['bundle'])
        ->condition($field, $parts[$part])
        ->sort('nid')
        ->range(0, 1)
        ->execute();
      if ($ids) {
        return $this->storage()->load(reset($ids));
      }
    }
    return NULL;
  }

  /**
   * Fills empty fields from the parts; returns whether anything changed.
   */
  private function fill(NodeInterface $node, array $parts): bool {
    $changed = FALSE;
    foreach (['email' => 'email', 'url' => 'webpage'] as $part => $field) {
      if (isset($parts[$part]) && $node->hasField($field) && $node->get($field)->isEmpty()) {
        $node->set($field, $part === 'url' ? ['uri' => $parts[$part]] : $parts[$part]);
        $changed = TRUE;
      }
    }
    $standIns = array_filter([$node->hasField('email') ? $node->get('email')->value : NULL, $node->hasField('webpage') ? $node->get('webpage')->uri : NULL]);
    if (isset($parts['name']) && in_array($node->label(), $standIns, TRUE)) {
      $node->setTitle($parts['name']);
      $changed = TRUE;
    }
    return $changed;
  }

  private function hasField(string $field): bool {
    return isset($this->entityFieldManager->getFieldDefinitions('node', $this->configuration['bundle'])[$field]);
  }

  private function storage(): EntityStorageInterface {
    return $this->entityTypeManager->getStorage('node');
  }

}
